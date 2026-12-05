# Changelog

## 0.1.1

- Security: resolve `react-router` to 7.18.7 for the copies pulled in by `@grafana/scenes` and `@grafana/ui` (GHSA-x8j4-g9rr-8j87). Build and types only: Grafana provides `react-router` at runtime, and the bundle is unchanged.

## 0.1.0

- Nodes page: hex map of nodes (Hostmap panel) by CPU, memory, disk IOPS, disk usage, pods, requests or packing, grouped and filtered by node labels, plus a nodes table.
- Node drilldown: node details, usage against requests and allocatable, and the pods running on the node.
- Packing page: requests against allocatable per node and idle requests.
- Configurable node label for node-exporter series.
- Dev server with Prometheus and a fake 29-node cluster.
