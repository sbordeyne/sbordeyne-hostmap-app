# Hostmap

Explore your Kubernetes nodes on a hex map, the way Grafana's Drilldown apps explore metrics and logs. No query writing needed.

## Features

- **Nodes**: one hexagon per node, grouped by any node label (node pool, zone, instance type...) and filtered by node labels. Pick the metric to colour by:
  - CPU usage, memory usage
  - Disk IOPS, disk usage
  - Pods per node
  - CPU requests, memory requests, node packing
- **Node details**: open a node from the nodes table to see its labels, kubelet and OS versions, usage against requests and allocatable, and every pod running on it.
- **Packing**: how full each node is by pod requests, which nodes cannot take more pods, and how much requested CPU and memory is never used.

## Requirements

- Grafana 13 or later.
- The [Hostmap panel](https://grafana.com/grafana/plugins/sbordeyne-hostmap-panel/) plugin, which draws the node maps.
- A Prometheus data source with:
  - [node-exporter](https://github.com/prometheus/node_exporter) for CPU, memory and disk,
  - [kube-state-metrics](https://github.com/kubernetes/kube-state-metrics) v2 for nodes, pods and requests,
  - cAdvisor (kubelet) for pod usage.

[kube-prometheus-stack](https://github.com/prometheus-community/helm-charts/tree/main/charts/kube-prometheus-stack) provides all of them.

## Configuration

node-exporter series must carry the Kubernetes node name in a label. By default the app reads it from `instance` and ignores a trailing `:port`. If your setup uses another label, such as `nodename`, set it in **Administration > Plugins > Hostmap > Configuration**.
