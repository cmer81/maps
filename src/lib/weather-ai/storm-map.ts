import { getWeatherAiStormsEnabled } from '$lib/runtime-env';

import { type PublicStormRun, reviewedPublicTable } from './storm-public';
import { stormFeatures, stormStyles } from './storm-render';

import type { LoadedRun } from './loader';
import type { Map as MapLibreMap } from 'maplibre-gl';

export interface StormOptions {
	tracks: boolean;
	wind: boolean;
	threshold: number;
}
export interface StormView extends StormOptions {
	pair: PublicStormRun;
	hour: number;
	validTime: string;
}

export function stormExpiry(pair: PublicStormRun): number {
	return Date.parse(pair.init) + 72 * 3_600_000;
}

// Le lecteur a contrôlé l'intégralité du document. Refaire la liaison au
// moment du rendu, notamment lors d’un changement de cycle ou de mode.
export function stormView(
	pair: PublicStormRun | null,
	run: Pick<LoadedRun, 'runId' | 'snapshotId' | 'initTime' | 'demo'> | undefined,
	validTime: string | undefined,
	options: StormOptions,
	now = Date.now()
): StormView | undefined {
	if (
		!pair ||
		!run ||
		run.demo ||
		!validTime ||
		!(options.tracks || options.wind) ||
		![60, 80, 100].includes(options.threshold) ||
		!getWeatherAiStormsEnabled() ||
		reviewedPublicTable()?.ref.sha256 !== pair.tableSha256 ||
		pair.runId !== run.runId ||
		pair.snapshotId !== run.snapshotId ||
		pair.init !== run.initTime ||
		!(now < stormExpiry(pair))
	)
		return;
	const lead = pair.leads.find((l) => l.valid_time === validTime);
	if (!lead) return;
	return { pair, hour: lead.lead_hours, validTime, ...options };
}

export const stormGeometry = ({ pair, hour, tracks, wind, threshold }: StormView) =>
	stormFeatures(pair, hour, threshold, tracks, wind, pair.qualifiedLeadHours.includes(hour));

const source = 'weatherAiEuropeanStorms';

// Une seule source pour les deux couches, sans repli sur l’ancien cycle. Le
// démontage est synchrone, y compris si le worker n'a pas encore répondu.
export function mountStorms(
	map: MapLibreMap,
	view: StormView,
	shown: (view: StormView | null) => void,
	unavailable: () => void
) {
	const data = stormGeometry(view);
	const layers = stormStyles(source, view.tracks).map((layer) => ({
		...layer,
		id: source + '-' + layer.id
	}));
	let stopped = false,
		visible = false;
	function clear() {
		if (visible) shown(null);
		visible = false;
		for (const { id } of layers) if (map.getLayer(id)) map.removeLayer(id);
		if (map.getSource(source)) map.removeSource(source);
	}
	function sync() {
		if (stopped) return;
		if (!map.getSource(source)) {
			if (visible) shown(null);
			visible = false;
			if (!map.isStyleLoaded()) return;
			map.addSource(source, { type: 'geojson', data });
		}
		if (!visible && map.isSourceLoaded(source)) {
			for (const layer of layers) {
				if (stopped) return;
				map.addLayer(layer);
			}
			if (stopped) return;
			visible = true;
			shown(view);
		}
	}
	function remove() {
		if (stopped) return;
		stopped = true;
		map.off('idle', sync);
		map.off('style.load', sync);
		map.off('sourcedata', loaded);
		map.off('error', failed);
		clear();
	}
	function loaded(event: { sourceId?: string }) {
		if (event.sourceId === source && !visible) sync();
	}
	function failed(event: { error: unknown; sourceId?: string }) {
		if (!stopped && event.sourceId === source) {
			remove();
			unavailable();
		}
	}
	map.on('idle', sync);
	map.on('style.load', sync);
	map.on('sourcedata', loaded);
	map.on('error', failed);
	sync();
	return remove;
}
