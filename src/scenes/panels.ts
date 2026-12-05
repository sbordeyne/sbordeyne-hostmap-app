import { DataLink, ThresholdsMode } from '@grafana/data';
import {
  PanelBuilders,
  SceneControlsSpacer,
  SceneDataTransformer,
  SceneFlexItem,
  SceneFlexLayout,
  SceneQueryRunner,
  SceneRefreshPicker,
  SceneTimePicker,
  FieldConfigOverridesBuilder,
  VariableValueSelectors,
} from '@grafana/scenes';
import { BigValueGraphMode, TableFieldOptions } from '@grafana/schema';
import { DATASOURCE, prefixRoute, ROUTES, VAR_DATASOURCE, VAR_GROUP_BY } from '../constants';
import { THRESHOLDS } from '../metrics';

export interface Query {
  refId: string;
  expr: string;
  legendFormat?: string;
}

export function rangeQueries(queries: Query[]) {
  return new SceneQueryRunner({
    datasource: DATASOURCE,
    queries: queries.map((q) => ({ legendFormat: '__auto', ...q, range: true, instant: false })),
  });
}

export function tableQueries(queries: Query[]) {
  return new SceneQueryRunner({
    datasource: DATASOURCE,
    queries: queries.map((q) => ({ ...q, range: false, instant: true, format: 'table' })),
  });
}

// One row per key, one column per query, `Value #<refId>` renamed to the given titles.
export function mergedTable(
  queries: Query[],
  columns: Record<string, string>,
  exclude: string[] = [],
  order: string[] = []
) {
  const renameByName = Object.fromEntries(Object.entries(columns).map(([refId, title]) => [`Value #${refId}`, title]));
  return new SceneDataTransformer({
    $data: tableQueries(queries),
    transformations: [
      { id: 'merge', options: {} },
      {
        id: 'organize',
        options: {
          excludeByName: Object.fromEntries(['Time', ...exclude].map((f) => [f, true])),
          indexByName: Object.fromEntries(order.map((f, i) => [f, i])),
          renameByName,
        },
      },
    ],
  });
}

export const PERCENT_THRESHOLDS = {
  mode: ThresholdsMode.Absolute,
  steps: THRESHOLDS.map((t, i) => ({ value: i === 0 ? -Infinity : t.ratio * 100, color: t.color })),
};

export function stat(title: string, unit: string, query: string, description?: string, percent = false) {
  const builder = PanelBuilders.stat()
    .setTitle(title)
    .setUnit(unit)
    .setData(rangeQueries([{ refId: 'A', expr: query }]))
    .setOption('graphMode', BigValueGraphMode.Area)
    .setOption('reduceOptions', { calcs: ['lastNotNull'], values: false, fields: '' });
  if (description) {
    builder.setDescription(description);
  }
  if (percent) {
    builder.setThresholds(PERCENT_THRESHOLDS).setMax(100).setMin(0);
  } else {
    builder.setColor({ mode: 'fixed', fixedColor: 'text' });
  }
  return builder.build();
}

export function statRow(panels: Array<ReturnType<typeof stat>>, height = 120) {
  return new SceneFlexItem({
    height,
    body: new SceneFlexLayout({
      direction: 'row',
      children: panels.map((body) => new SceneFlexItem({ body })),
    }),
  });
}

export function controls() {
  return [
    new VariableValueSelectors({}),
    new SceneControlsSpacer(),
    new SceneTimePicker({ isOnCanvas: true }),
    new SceneRefreshPicker({ isOnCanvas: true }),
  ];
}

// Node name column with a drilldown link, and the group-by label column named after the selected label.
export function nodeColumns(b: FieldConfigOverridesBuilder<TableFieldOptions>) {
  b.matchFieldsWithName('node')
    .overrideLinks([nodeLink()])
    .overrideDisplayName('Node')
    .overrideCustomFieldConfig('width', 320);
  b.matchFieldsWithNameByRegex('/^label_/')
    .overrideDisplayName(`\${${VAR_GROUP_BY}:text}`)
    .overrideCustomFieldConfig('width', 160);
}

// Data link opening the node drilldown, keeping time range and data source.
export function nodeLink(): DataLink {
  return {
    title: 'Open node details',
    url: `${prefixRoute(ROUTES.Nodes)}/node/\${__value.raw}/overview?\${__url_time_range}&var-${VAR_DATASOURCE}=\${${VAR_DATASOURCE}}`,
  };
}
