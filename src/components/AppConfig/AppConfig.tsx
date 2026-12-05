import React, { SyntheticEvent, useState } from 'react';
import { lastValueFrom } from 'rxjs';
import { css } from '@emotion/css';
import { AppPluginMeta, GrafanaTheme2, PluginConfigPageProps, PluginMeta } from '@grafana/data';
import { getBackendSrv, locationService } from '@grafana/runtime';
import { Button, Field, FieldSet, Input, useStyles2 } from '@grafana/ui';
import { AppSettings, DEFAULT_SETTINGS } from '../../constants';
import { testIds } from '../testIds';

export interface AppConfigProps extends PluginConfigPageProps<AppPluginMeta<AppSettings>> {}

const AppConfig = ({ plugin }: AppConfigProps) => {
  const styles = useStyles2(getStyles);
  const { enabled, pinned, jsonData } = plugin.meta;
  const [nodeLabel, setNodeLabel] = useState(jsonData?.nodeExporterNodeLabel ?? DEFAULT_SETTINGS.nodeExporterNodeLabel);

  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault();
    updatePluginAndReload(plugin.meta.id, {
      enabled,
      pinned,
      jsonData: { ...jsonData, nodeExporterNodeLabel: nodeLabel.trim() || DEFAULT_SETTINGS.nodeExporterNodeLabel },
    });
  };

  return (
    <form onSubmit={onSubmit} data-testid={testIds.appConfig.container}>
      <FieldSet label="Metrics" className={styles.fieldSet}>
        <Field
          label="Node label on node-exporter metrics"
          description='Label holding the Kubernetes node name on node-exporter series, such as "instance" (kube-prometheus-stack) or "nodename". A trailing ":port" is ignored.'
        >
          <Input
            id="node-exporter-node-label"
            width={40}
            data-testid={testIds.appConfig.nodeLabel}
            value={nodeLabel}
            placeholder={DEFAULT_SETTINGS.nodeExporterNodeLabel}
            onChange={(e) => setNodeLabel(e.currentTarget.value)}
          />
        </Field>
        <Button type="submit" data-testid={testIds.appConfig.submit}>
          Save settings
        </Button>
      </FieldSet>
    </form>
  );
};

export default AppConfig;

const getStyles = (theme: GrafanaTheme2) => ({
  fieldSet: css({
    marginTop: theme.spacing(4),
  }),
});

const updatePluginAndReload = async (pluginId: string, data: Partial<PluginMeta<AppSettings>>) => {
  try {
    await lastValueFrom(getBackendSrv().fetch({ url: `/api/plugins/${pluginId}/settings`, method: 'POST', data }));
    // Plugin settings are only read at load time.
    locationService.reload();
  } catch (e) {
    console.error('Error while updating the plugin', e);
  }
};
