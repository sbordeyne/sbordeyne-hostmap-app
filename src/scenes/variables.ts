import { MetricFindValue } from '@grafana/data';
import { getDataSourceSrv, locationService } from '@grafana/runtime';
import {
  AdHocFiltersVariable,
  CustomVariable,
  DataSourceVariable,
  QueryVariable,
  sceneGraph,
  SceneObject,
} from '@grafana/scenes';
import { DATASOURCE, VAR_DATASOURCE, VAR_FILTERS, VAR_GROUP_BY, VAR_METRIC } from '../constants';
import { displayLabel, METRIC_VARIABLE_QUERY, MetricId } from '../metrics';

// Node labels used for grouping by default, most specific first (GKE, EKS, Karpenter, AKS, then generic).
export const PREFERRED_GROUP_LABELS = [
  'label_cloud_google_com_gke_nodepool',
  'label_eks_amazonaws_com_nodegroup',
  'label_karpenter_sh_nodepool',
  'label_kubernetes_azure_com_agentpool',
  'label_node_kubernetes_io_instance_type',
  'label_topology_kubernetes_io_zone',
];

export function datasourceVariable() {
  return new DataSourceVariable({ name: VAR_DATASOURCE, label: 'Data source', pluginId: 'prometheus' });
}

export function metricVariable(value: MetricId = 'cpu') {
  return new CustomVariable({ name: VAR_METRIC, label: 'Metric', query: METRIC_VARIABLE_QUERY, value });
}

export function groupByVariable() {
  const variable = new QueryVariable({
    name: VAR_GROUP_BY,
    label: 'Group by',
    datasource: DATASOURCE,
    query: { query: 'label_names(kube_node_labels)', refId: VAR_GROUP_BY },
    // Keep the full label as value, show it without the kube-state-metrics prefix.
    regex: '/(?<value>label_(?<text>.+))/',
  });

  variable.addActivationHandler(() => {
    if (locationService.getSearchObject()[`var-${VAR_GROUP_BY}`]) {
      return;
    }
    const sub = variable.subscribeToState((state) => {
      if (state.loading || state.options.length === 0) {
        return;
      }
      sub.unsubscribe();
      const values = state.options.map((o) => String(o.value));
      const preferred = PREFERRED_GROUP_LABELS.find((label) => values.includes(label));
      if (preferred && preferred !== state.value) {
        variable.changeValueTo(preferred, displayLabel(preferred));
      }
    });
    return () => sub.unsubscribe();
  });

  return variable;
}

async function findValues(scene: SceneObject, query: string): Promise<MetricFindValue[]> {
  const ds = await getDataSourceSrv().get(sceneGraph.interpolate(scene, DATASOURCE.uid));
  return (await ds.metricFindQuery?.(query)) ?? [];
}

// Filters apply to kube_node_labels only, so keys are node labels.
export function filtersVariable() {
  return new AdHocFiltersVariable({
    name: VAR_FILTERS,
    label: 'Filters',
    datasource: DATASOURCE,
    applyMode: 'manual',
    getTagKeysProvider: async (variable) => {
      const keys = await findValues(variable, 'label_names(kube_node_labels)');
      const values = keys
        .map((k) => String(k.text))
        .filter((k) => k === 'node' || k.startsWith('label_'))
        .map((k) => ({ text: displayLabel(k), value: k }));
      return { replace: true, values };
    },
    getTagValuesProvider: async (variable, filter) => {
      const values = await findValues(variable, `label_values(kube_node_labels, ${filter.key})`);
      return { replace: true, values: values.map((v) => ({ text: String(v.text), value: String(v.text) })) };
    },
  });
}
