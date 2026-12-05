import React from 'react';
import { css } from '@emotion/css';
import { DataFrame, GrafanaTheme2 } from '@grafana/data';
import { SceneComponentProps, sceneGraph, SceneObjectBase, SceneObjectState, SceneQueryRunner } from '@grafana/scenes';
import { LoadingPlaceholder, Tag, useStyles2 } from '@grafana/ui';
import { DATASOURCE } from '../../constants';
import { displayLabel } from '../../metrics';
import { testIds } from '../testIds';

const INFO_FIELDS: Record<string, string> = {
  internal_ip: 'Internal IP',
  kubelet_version: 'Kubelet',
  container_runtime_version: 'Runtime',
  os_image: 'OS image',
  kernel_version: 'Kernel',
};

export interface NodeInfoState extends SceneObjectState {
  // Node name as an escaped PromQL regex.
  node: string;
}

// Shows kube_node_info details and the node labels, like `kubectl describe node` headers.
export class NodeInfo extends SceneObjectBase<NodeInfoState> {
  static Component = NodeInfoRenderer;

  constructor(state: NodeInfoState) {
    super({
      $data: new SceneQueryRunner({
        datasource: DATASOURCE,
        queries: [
          {
            refId: 'info',
            expr: `kube_node_info{node=~"${state.node}"}`,
            instant: true,
            range: false,
            format: 'table',
          },
          {
            refId: 'labels',
            expr: `kube_node_labels{node=~"${state.node}"}`,
            instant: true,
            range: false,
            format: 'table',
          },
        ],
      }),
      ...state,
    });
  }
}

export function firstRow(frame: DataFrame | undefined): Record<string, string> {
  if (!frame || frame.length === 0) {
    return {};
  }
  return Object.fromEntries(frame.fields.map((f) => [f.name, String(f.values[0] ?? '')]));
}

function NodeInfoRenderer({ model }: SceneComponentProps<NodeInfo>) {
  const styles = useStyles2(getStyles);
  const { data } = sceneGraph.getData(model).useState();
  if (!data?.series.length) {
    return <LoadingPlaceholder text="Loading node details..." />;
  }

  const info = firstRow(data.series.find((f) => f.refId === 'info'));
  const labels = Object.entries(firstRow(data.series.find((f) => f.refId === 'labels'))).filter(([k]) =>
    k.startsWith('label_')
  );

  return (
    <div className={styles.wrapper} data-testid={testIds.nodeInfo.container}>
      <dl className={styles.facts}>
        {Object.entries(INFO_FIELDS)
          .filter(([key]) => info[key])
          .map(([key, title]) => (
            <div key={key}>
              <dt className={styles.term}>{title}</dt>
              <dd className={styles.value}>{info[key]}</dd>
            </div>
          ))}
      </dl>
      <div className={styles.labels}>
        {labels.map(([key, value]) => (
          <Tag key={key} name={`${displayLabel(key)}=${value}`} colorIndex={9} />
        ))}
      </div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1.5),
    padding: theme.spacing(1.5, 2),
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
  }),
  facts: css({
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(3),
    margin: 0,
  }),
  term: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.pxToRem(12),
  }),
  value: css({
    margin: 0,
    fontFamily: theme.typography.fontFamilyMonospace,
  }),
  labels: css({
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(0.5),
  }),
});
