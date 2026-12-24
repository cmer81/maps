// Géométrie commune aux documents privés et publics, après vérification par leur lecteur.
import { coneFeatures, levels, strokes } from './storm-cones';

import type { PublicStormRun } from './storm-public';
import type { StormRun } from './storms';
import type { LayerSpecification } from 'maplibre-gl';

export const phases = {
	extratropical: 'à cœur froid',
	hybrid: 'hybride',
	tropical: 'd’aspect tropical'
};
export const palette = ['#134c66', '#7e3686', '#963c24'];
export const scale = ['transparent', '#91c9c4', '#38969f', '#254774'];
export function stormLabel(
	{ official_name, public_term }: { official_name: { name: string } | null; public_term: string },
	index: number
) {
	if (!official_name) return 'Dépression ' + (index + 1);
	return (public_term === 'tempête' ? 'Tempête ' : 'Dépression, ex-') + official_name.name;
}

export function stormFeatures(
	run: StormRun | PublicStormRun | undefined,
	hour: number,
	threshold: number,
	tracks: boolean,
	wind: boolean,
	cones: boolean
): GeoJSON.FeatureCollection {
	const features: GeoJSON.Feature[] = [];
	const lead = run?.leads.find((l) => l.lead_hours === hour);
	if (!run || !lead || ![60, 80, 100].includes(threshold))
		return { type: 'FeatureCollection', features };
	if (wind)
		lead.members_above[threshold].forEach((count, i) => {
			if (!count) return;
			const x = (i % 86) - 45.5,
				y = Math.floor(i / 86) + 24.5;
			features.push({
				type: 'Feature',
				properties: { count },
				geometry: {
					type: 'Polygon',
					coordinates: [
						[
							[x, y],
							[x + 1, y],
							[x + 1, y + 1],
							[x, y + 1],
							[x, y]
						]
					]
				}
			});
		});
	if (tracks)
		for (const storm of run.storms) {
			if (cones) features.push(...coneFeatures(storm.cone, hour));
			for (const m of storm.members) {
				const path = m.track.filter((p) => p.lead_hours <= hour).map((p) => [p.lon, p.lat]);
				const properties = { color: palette[m.member] };
				if (path.length > 1)
					features.push({
						type: 'Feature',
						properties,
						geometry: { type: 'LineString', coordinates: path }
					});
				if (m.track[hour / 6])
					features.push({
						type: 'Feature',
						properties,
						geometry: { type: 'Point', coordinates: path[path.length - 1] }
					});
			}
		}
	return { type: 'FeatureCollection', features };
}

export function stormStyles(source: string, approved: boolean) {
	const layers: LayerSpecification[] = [];
	layers.push({
		id: 'model-wind',
		type: 'fill',
		source,
		filter: ['==', ['geometry-type'], 'Polygon'],
		paint: {
			'fill-color': [
				'match',
				['get', 'count'],
				1,
				scale[1],
				2,
				scale[2],
				3,
				scale[3],
				'transparent'
			],
			'fill-opacity': 0.66
		}
	});
	layers.push({
		id: 'paths',
		type: 'line',
		source,
		filter: ['all', ['==', ['geometry-type'], 'LineString'], ['has', 'color']],
		paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [2, 1] }
	});
	if (approved) {
		layers.push({
			id: 'cone-halo',
			type: 'line',
			source,
			filter: ['all', ['==', ['geometry-type'], 'LineString'], ['has', 'cone']],
			paint: {
				'line-color': 'white',
				'line-width': ['match', ['get', 'cone'], '0.90', 7, 4.5],
				'line-opacity': 0.8
			}
		});
		for (const level of levels) {
			layers.push({
				id: 'cone-' + level,
				type: 'line',
				source,
				filter: ['==', ['get', 'cone'], level],
				paint: {
					'line-color': strokes[level],
					'line-width': level === '0.90' ? 5 : 2.5,
					...(level === '0.90' ? { 'line-dasharray': [2, 1] } : {})
				}
			});
		}
	}
	layers.push({
		id: 'centres',
		type: 'circle',
		source,
		filter: ['all', ['==', ['geometry-type'], 'Point'], ['has', 'color']],
		paint: {
			'circle-color': ['get', 'color'],
			'circle-radius': 6,
			'circle-stroke-width': 2,
			'circle-stroke-color': 'white'
		}
	});
	if (approved)
		layers.push({
			id: 'cone-centre',
			type: 'circle',
			source,
			filter: ['==', ['get', 'cone'], 'centre'],
			paint: {
				'circle-color': 'white',
				'circle-radius': 3,
				'circle-stroke-width': 3,
				'circle-stroke-color': '#20172d'
			}
		});
	return layers;
}
