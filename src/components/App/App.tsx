import React from 'react';
import { AppRootProps } from '@grafana/data';
import { config } from '@grafana/runtime';
import { SceneApp, useSceneApp } from '@grafana/scenes';
import { Alert, TextLink } from '@grafana/ui';
import { AppSettings, DEFAULT_SETTINGS } from '../../constants';
import { HOSTMAP_PANEL_ID } from '../../scenes/hexmap';
import { getPages } from '../../scenes/pages';
import { PluginPropsContext } from '../../utils/utils.plugin';

function AppWithScenes({ settings }: { settings: AppSettings }) {
  const nodeLabel = settings.nodeExporterNodeLabel || DEFAULT_SETTINGS.nodeExporterNodeLabel;
  const scene = useSceneApp(
    () =>
      new SceneApp({
        pages: getPages(nodeLabel),
        urlSyncOptions: { updateUrlOnInit: true, createBrowserHistorySteps: true },
      })
  );
  return (
    <>
      {/* isPanelPluginInstalled is missing from older Grafana 13 runtimes. */}
      {/* eslint-disable-next-line @typescript-eslint/no-deprecated */}
      {!config.panels[HOSTMAP_PANEL_ID] && (
        <Alert severity="warning" title="Hostmap panel is not installed">
          The node maps use the Hostmap panel plugin. Install it from the{' '}
          <TextLink href={`/plugins/${HOSTMAP_PANEL_ID}`}>plugin catalog</TextLink>.
        </Alert>
      )}
      <scene.Component model={scene} />
    </>
  );
}

function App(props: AppRootProps<AppSettings>) {
  return (
    <PluginPropsContext.Provider value={props}>
      <AppWithScenes settings={props.meta.jsonData ?? {}} />
    </PluginPropsContext.Provider>
  );
}

export default App;
