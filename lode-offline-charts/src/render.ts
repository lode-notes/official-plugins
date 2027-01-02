import { watchChartFile, type ChartFileReader } from './chart-file';
import { drawChart, message } from './plot';
import { parseChartConfig } from './data';
import type { ChartChoices, Dataset } from './data';
import './render.css';

export { drawChart } from './plot';

export async function renderChart(output: HTMLElement, settings: string,
  table: (id: string) => Promise<Dataset>, reader: ChartFileReader, signal: AbortSignal, onLayout: () => void) {
  const show = (content: HTMLElement) => {
    if (signal.aborted) return;
    output.replaceChildren(content);
    onLayout();
  };
  const fail = (error: unknown) => show(message(error instanceof Error ? error.message : String(error)));
  const draw = (config: ChartChoices, data: Dataset) => {
    if (signal.aborted) return;
    try { show(drawChart(config, data, output.ownerDocument)); }
    catch (error) { fail(error); }
  };
  try {
    let config;
    try { config = parseChartConfig(settings); }
    catch { throw new Error('Invalid chart settings. Check the lode-chart block in Source view.'); }
    if (config.source.kind === 'table') {
      draw(config, await table(config.source.id));
    } else {
      show(message(`Reading linked ${config.source.kind.toUpperCase()}…`));
      watchChartFile(reader, config.source, () => !signal.aborted && output.isConnected, (state) => {
        if ('error' in state) fail(state.error);
        else draw(config, state.data);
      });
    }
  } catch (error) { fail(error); }
}
