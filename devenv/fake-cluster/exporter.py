"""Fake Kubernetes cluster exporter for the dev server.

Serves node-exporter, kube-state-metrics and cAdvisor style series for a
synthetic GKE-like cluster, so the app has realistic data without a cluster.
Standard library only.
"""

import math
import random
import time
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

GIB = 1024**3
SEED = 42
PORT = 9100

NODEPOOLS = [
    # name, machine type, count, cores, memory GiB, base load
    ("default-pool", "e2-standard-4", 12, 4, 16, 0.35),
    ("highmem-pool", "n2d-highmem-8", 6, 8, 64, 0.25),
    ("batch-pool", "c2-standard-16", 8, 16, 64, 0.65),
    ("monitoring-pool", "e2-standard-8", 3, 8, 32, 0.45),
]
ZONES = ["europe-west1-b", "europe-west1-c", "europe-west1-d"]

WORKLOADS = [
    # namespace, deployment, replicas, cpu request (cores), memory request GiB, nodepool
    ("api", "api-gateway", 6, 0.5, 1.0, "default-pool"),
    ("api", "users", 8, 0.25, 0.5, "default-pool"),
    ("api", "matching", 10, 0.5, 1.5, "default-pool"),
    ("api", "notifications", 4, 0.2, 0.5, "default-pool"),
    ("search", "elasticsearch", 6, 2.0, 24.0, "highmem-pool"),
    ("cache", "redis", 6, 1.0, 12.0, "highmem-pool"),
    ("batch", "feature-pipeline", 12, 4.0, 8.0, "batch-pool"),
    ("batch", "ml-training", 6, 6.0, 16.0, "batch-pool"),
    ("monitoring", "prometheus", 2, 2.0, 12.0, "monitoring-pool"),
    ("monitoring", "grafana", 2, 0.5, 1.0, "monitoring-pool"),
    ("monitoring", "loki", 3, 1.0, 4.0, "monitoring-pool"),
]
DAEMONSETS = [
    # namespace, daemonset, cpu request, memory request GiB
    ("kube-system", "kube-proxy", 0.1, 0.1),
    ("kube-system", "fluentbit", 0.1, 0.2),
    ("monitoring", "node-exporter", 0.05, 0.05),
]


def suffix(rng, n=5):
    return "".join(rng.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(n))


@dataclass
class Pod:
    namespace: str
    name: str
    owner_kind: str
    owner_name: str
    cpu_request: float
    mem_request: float
    usage_ratio: float
    phase: str = "Running"
    cpu_seconds: float = 0.0


@dataclass
class Node:
    name: str
    ip: str
    pool: str
    machine: str
    zone: str
    cores: int
    memory: int
    base_load: float
    phase: float
    pods: list = field(default_factory=list)
    cpu_seconds: dict = field(default_factory=lambda: {"idle": 0.0, "user": 0.0, "system": 0.0, "iowait": 0.0})
    disk_reads: float = 0.0
    disk_writes: float = 0.0
    disk_size: int = 100 * GIB
    disk_used_ratio: float = 0.3


def requested(node, attr):
    return sum(getattr(p, attr) for p in node.pods)


def build_cluster():
    rng = random.Random(SEED)
    nodes = []
    for pool, machine, count, cores, mem, load in NODEPOOLS:
        group = suffix(rng, 8)
        for i in range(count):
            nodes.append(
                Node(
                    name=f"gke-prod-{pool}-{group}-{suffix(rng, 4)}",
                    ip=f"10.132.{len(nodes) // 250}.{len(nodes) % 250 + 2}",
                    pool=pool,
                    machine=machine,
                    zone=ZONES[i % len(ZONES)],
                    cores=cores,
                    memory=mem * GIB,
                    base_load=min(0.95, max(0.05, load + rng.uniform(-0.2, 0.25))),
                    phase=rng.uniform(0, 2 * math.pi),
                    disk_size=(200 if pool == "highmem-pool" else 100) * GIB,
                    disk_used_ratio=rng.uniform(0.15, 0.92),
                )
            )

    for node in nodes:
        for ns, ds, cpu, mem in DAEMONSETS:
            node.pods.append(Pod(ns, f"{ds}-{suffix(rng)}", "DaemonSet", ds, cpu, mem * GIB, rng.uniform(0.3, 0.9)))

    for ns, deploy, replicas, cpu, mem, pool in WORKLOADS:
        candidates = [n for n in nodes if n.pool == pool]
        rs = f"{deploy}-{suffix(rng, 9)}"
        for _ in range(replicas):
            # Least-requested placement among nodes that fit, like the default scheduler.
            fits = [n for n in candidates if requested(n, "cpu_request") + cpu <= n.cores - 0.2
                    and requested(n, "mem_request") + mem * GIB <= n.memory * 0.92]
            if not fits:
                continue
            node = min(fits, key=lambda n: requested(n, "cpu_request") / n.cores + rng.uniform(0, 0.2))
            node.pods.append(Pod(ns, f"{rs}-{suffix(rng)}", "ReplicaSet", rs, cpu, mem * GIB, rng.uniform(0.2, 1.4)))
    return nodes


class Cluster:
    def __init__(self):
        self.nodes = build_cluster()
        self.last = time.time()
        self.rng = random.Random(SEED + 1)

    def advance(self):
        now = time.time()
        dt, self.last = now - self.last, now
        for node in self.nodes:
            wave = 0.12 * math.sin(now / 600 + node.phase)
            load = min(0.99, max(0.02, node.base_load + wave + self.rng.uniform(-0.04, 0.04)))
            busy = node.cores * dt * load
            node.cpu_seconds["user"] += busy * 0.75
            node.cpu_seconds["system"] += busy * 0.2
            node.cpu_seconds["iowait"] += busy * 0.05
            node.cpu_seconds["idle"] += node.cores * dt - busy
            iops = 40 + 900 * load * (3 if node.pool == "highmem-pool" else 1)
            node.disk_reads += dt * iops * 0.4
            node.disk_writes += dt * iops * 0.6
            for pod in node.pods:
                if pod.phase == "Running":
                    pod.cpu_seconds += dt * pod.cpu_request * pod.usage_ratio * (1 + wave)
        return now

    def render(self):
        self.advance()
        out = []

        def metric(name, kind, help_text, samples):
            out.append(f"# HELP {name} {help_text}")
            out.append(f"# TYPE {name} {kind}")
            for labels, value in samples:
                rendered = ",".join(f'{k}="{v}"' for k, v in labels.items())
                out.append(f"{name}{{{rendered}}} {value}")

        def inst(n):
            return f"{n.name}:9100"

        metric(
            "node_cpu_seconds_total", "counter", "Seconds the CPUs spent in each mode.",
            [
                ({"instance": inst(n), "job": "node-exporter", "cpu": str(c), "mode": mode}, secs / n.cores)
                for n in self.nodes for mode, secs in n.cpu_seconds.items() for c in range(n.cores)
            ],
        )
        metric("node_memory_MemTotal_bytes", "gauge", "Memory total.",
               [({"instance": inst(n), "job": "node-exporter"}, n.memory) for n in self.nodes])
        metric("node_memory_MemAvailable_bytes", "gauge", "Memory available.",
               [({"instance": inst(n), "job": "node-exporter"}, n.memory - self.memory_used(n)) for n in self.nodes])
        disk = {"device": "nvme0n1"}
        metric("node_disk_reads_completed_total", "counter", "Reads completed.",
               [({"instance": inst(n), "job": "node-exporter", **disk}, n.disk_reads) for n in self.nodes])
        metric("node_disk_writes_completed_total", "counter", "Writes completed.",
               [({"instance": inst(n), "job": "node-exporter", **disk}, n.disk_writes) for n in self.nodes])
        fs = {"device": "/dev/nvme0n1p1", "fstype": "ext4", "mountpoint": "/"}
        metric("node_filesystem_size_bytes", "gauge", "Filesystem size.",
               [({"instance": inst(n), "job": "node-exporter", **fs}, n.disk_size) for n in self.nodes])
        metric("node_filesystem_avail_bytes", "gauge", "Filesystem available.",
               [({"instance": inst(n), "job": "node-exporter", **fs}, int(n.disk_size * (1 - n.disk_used_ratio)))
                for n in self.nodes])
        metric("node_uname_info", "gauge", "Uname info.",
               [({"instance": inst(n), "job": "node-exporter", "nodename": n.name, "release": "6.6.72+",
                  "machine": "x86_64", "sysname": "Linux"}, 1) for n in self.nodes])

        ksm = {"job": "kube-state-metrics"}
        metric("kube_node_info", "gauge", "Node info.",
               [({**ksm, "node": n.name, "internal_ip": n.ip, "kernel_version": "6.6.72+",
                  "kubelet_version": "v1.33.5-gke.1080000", "os_image": "Container-Optimized OS from Google",
                  "container_runtime_version": "containerd://2.0.6", "provider_id": f"gce://prod/{n.zone}/{n.name}"}, 1)
                for n in self.nodes])
        metric("kube_node_labels", "gauge", "Node labels.",
               [({**ksm, "node": n.name,
                  "label_cloud_google_com_gke_nodepool": n.pool,
                  "label_node_kubernetes_io_instance_type": n.machine,
                  "label_topology_kubernetes_io_zone": n.zone,
                  "label_topology_kubernetes_io_region": "europe-west1",
                  "label_kubernetes_io_arch": "amd64",
                  "label_kubernetes_io_os": "linux"}, 1) for n in self.nodes])
        for name in ("kube_node_status_allocatable", "kube_node_status_capacity"):
            metric(name, "gauge", "Node resources.", [
                sample for n in self.nodes for sample in (
                    ({**ksm, "node": n.name, "resource": "cpu", "unit": "core"},
                     n.cores - (0.0 if name.endswith("capacity") else 0.2)),
                    ({**ksm, "node": n.name, "resource": "memory", "unit": "byte"},
                     n.memory - (0 if name.endswith("capacity") else int(n.memory * 0.08))),
                    ({**ksm, "node": n.name, "resource": "pods", "unit": "integer"}, 110),
                )
            ])
        metric("kube_node_status_condition", "gauge", "Node conditions.",
               [({**ksm, "node": n.name, "condition": "Ready", "status": "true"}, 1) for n in self.nodes])
        metric("kube_pod_info", "gauge", "Pod info.",
               [({**ksm, "namespace": p.namespace, "pod": p.name, "node": n.name, "host_ip": n.ip,
                  "created_by_kind": p.owner_kind, "created_by_name": p.owner_name}, 1)
                for n in self.nodes for p in n.pods])
        metric("kube_pod_status_phase", "gauge", "Pod phase.",
               [({**ksm, "namespace": p.namespace, "pod": p.name, "phase": phase}, int(p.phase == phase))
                for n in self.nodes for p in n.pods for phase in ("Pending", "Running", "Succeeded", "Failed")])
        metric("kube_pod_container_resource_requests", "gauge", "Container requests.", [
            sample for n in self.nodes for p in n.pods for sample in (
                ({**ksm, "namespace": p.namespace, "pod": p.name, "container": p.owner_name.split("-")[0],
                  "node": n.name, "resource": "cpu", "unit": "core"}, p.cpu_request),
                ({**ksm, "namespace": p.namespace, "pod": p.name, "container": p.owner_name.split("-")[0],
                  "node": n.name, "resource": "memory", "unit": "byte"}, int(p.mem_request)),
            )
        ])

        cad = {"job": "kubelet", "metrics_path": "/metrics/cadvisor"}
        metric("container_cpu_usage_seconds_total", "counter", "Container CPU usage.",
               [({**cad, "namespace": p.namespace, "pod": p.name, "container": p.owner_name.split("-")[0],
                  "node": n.name}, p.cpu_seconds) for n in self.nodes for p in n.pods if p.phase == "Running"])
        metric("container_memory_working_set_bytes", "gauge", "Container working set.",
               [({**cad, "namespace": p.namespace, "pod": p.name, "container": p.owner_name.split("-")[0],
                  "node": n.name}, int(p.mem_request * min(1.3, p.usage_ratio)))
                for n in self.nodes for p in n.pods if p.phase == "Running"])
        return "\n".join(out) + "\n"

    @staticmethod
    def memory_used(node):
        pods = sum(p.mem_request * min(1.3, p.usage_ratio) for p in node.pods if p.phase == "Running")
        return int(min(node.memory * 0.97, pods + node.memory * 0.08))


CLUSTER = Cluster()


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/metrics":
            self.send_error(404)
            return
        body = CLUSTER.render().encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; version=0.0.4")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
