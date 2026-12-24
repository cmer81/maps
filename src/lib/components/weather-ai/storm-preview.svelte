<script lang="ts">
	import { onMount } from 'svelte';

	import { type GeoJSONSource, Map, type StyleSpecification, setWorkerUrl } from 'maplibre-gl';
	import worker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import 'maplibre-gl/dist/maplibre-gl.css';

	import style from '$lib/basemap/minimal-light.json';
	import { levels, strokes } from '$lib/weather-ai/storm-cones';
	import {
		type StormRun,
		coneDecision,
		frame,
		mention,
		palette,
		phases,
		scale,
		stormLabel,
		stormSelection
	} from '$lib/weather-ai/storms';

	import StormConeLegend from './storm-cone-legend.svelte';

	let target: HTMLDivElement;
	let source = $state.raw<GeoJSONSource>();
	let run = $state.raw<StormRun>();
	let hour = $state(6);
	let threshold = $state(80);
	let error = $state(false);
	const approved = coneDecision();
	const selection = stormSelection((next, failed) => {
		run = next;
		error = failed;
		hour = 6;
	});
	onMount(() => {
		setWorkerUrl(worker);
		const map = new Map({
			container: target,
			style: style as StyleSpecification,
			center: [-4, 49],
			zoom: 3
		});
		map.on('load', () => {
			map.addSource('storms', {
				type: 'geojson',
				data: { type: 'FeatureCollection', features: [] }
			});
			map.addLayer({
				id: 'model-wind',
				type: 'fill',
				source: 'storms',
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
			map.addLayer({
				id: 'paths',
				type: 'line',
				source: 'storms',
				filter: ['all', ['==', ['geometry-type'], 'LineString'], ['has', 'color']],
				paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [2, 1] }
			});
			if (approved) {
				map.addLayer({
					id: 'cone-halo',
					type: 'line',
					source: 'storms',
					filter: ['all', ['==', ['geometry-type'], 'LineString'], ['has', 'cone']],
					paint: {
						'line-color': 'white',
						'line-width': ['match', ['get', 'cone'], '0.90', 7, 4.5],
						'line-opacity': 0.8
					}
				});
				for (const level of levels) {
					map.addLayer({
						id: 'cone-' + level,
						type: 'line',
						source: 'storms',
						filter: ['==', ['get', 'cone'], level],
						paint: {
							'line-color': strokes[level],
							'line-width': level === '0.90' ? 5 : 2.5,
							...(level === '0.90' ? { 'line-dasharray': [2, 1] } : {})
						}
					});
				}
			}
			map.addLayer({
				id: 'centres',
				type: 'circle',
				source: 'storms',
				filter: ['all', ['==', ['geometry-type'], 'Point'], ['has', 'color']],
				paint: {
					'circle-color': ['get', 'color'],
					'circle-radius': 6,
					'circle-stroke-width': 2,
					'circle-stroke-color': 'white'
				}
			});
			if (approved)
				map.addLayer({
					id: 'cone-centre',
					type: 'circle',
					source: 'storms',
					filter: ['==', ['get', 'cone'], 'centre'],
					paint: {
						'circle-color': 'white',
						'circle-radius': 3,
						'circle-stroke-width': 3,
						'circle-stroke-color': '#20172d'
					}
				});
			source = map.getSource<GeoJSONSource>('storms');
		});
		return () => {
			selection.clear();
			map.remove();
		};
	});
	$effect(() => {
		source?.setData(frame(run, hour, threshold));
	});
</script>

<div class="preview">
	<div class="storm-map" bind:this={target}></div>
	<aside>
		<h1>Dépressions européennes</h1>
		{#if import.meta.env.WAI_STORM_STAGING}
			<p><strong>Simulation sur données fictives</strong> · Aucune prévision réelle</p>
		{:else}
			<p>
				Rejeu privé · {run?.withTable ? 'Table extratropicale vérifiée' : 'Aucun cône qualifié'}
			</p>
		{/if}
		<a href="https://vigilance.meteofrance.fr/" target="_blank" rel="noreferrer">{mention}</a>
		<label
			>Sélectionner {approved ? 'les fichiers locaux' : 'les trois fichiers locaux'}
			<input
				type="file"
				multiple
				accept=".json"
				onchange={(e) => {
					const files = Array.from(e.currentTarget.files ?? []);
					e.currentTarget.value = '';
					void selection.open(files);
				}}
			/></label
		>
		{#if !run?.withTable}<p>
				Cycle CPU · storms.json, wind.json et report.json<br />Miroir Gold · storms.json,
				part-0.json et le reçu .private.json du cycle
				{#if approved}<br />Pour les cônes, joindre extratropical-cones-v1.json.{/if}
			</p>{/if}
		{#if error}<p role="alert">
				Fichiers incomplets ou incompatibles. Les deux couches sont masquées.
			</p>{/if}
		{#if run}
			<button type="button" onclick={selection.clear}>Retirer les deux couches</button>
			<p>Cycle {run.init.replace('T', ' ').slice(0, 16)} UTC</p>
			<label
				>Validité {run.leads[hour / 6 - 1].valid_time.replace('T', ' ').slice(0, 16)} UTC · +{hour} h
				<input type="range" min="6" max="72" step="6" bind:value={hour} /></label
			>
			<label
				>Vent instantané à 10 m · grille 1°
				<select bind:value={threshold}
					>{#each [60, 80, 100] as value (value)}<option {value}>≥ {value} km/h</option
						>{/each}</select
				></label
			>
			<div class="legend">
				{#each scale as color, i (color)}<span><i style:background={color}></i>{i} sur 3</span
					>{/each}
			</div>
			<p>Nombre de membres atteignant le seuil. Le modèle ne fournit pas de rafales locales.</p>
			{#each run.storms as storm, n (storm.storm_id)}
				<h2>
					{stormLabel(storm, n)} · {storm.members.filter((m) => m.track[hour / 6]).length} sur 3
				</h2>
				{#if approved && run.withTable}<StormConeLegend cone={storm.cone} {hour} />{/if}
				{#each storm.members as member (member.member)}
					{@const point = member.track[hour / 6]}
					<p>
						<i style:background={palette[member.member]}></i>M{member.member}
						{#if point}
							· {point.structure_label ? phases[point.structure_label] : 'structure indéterminée'} · {point.mslp_min_hpa.toFixed(
								1
							)} hPa
							<br />Vent max. à 1 000 km ou moins · {point.max_wind10_kmh} km/h
							{#if point.deepening_24h_hpa !== null}<br />Creusement · {point.deepening_24h_hpa.toFixed(
									1
								)} hPa en 24 h{/if}
						{:else}
							· suivi terminé{/if}
					</p>
				{/each}
			{:else}<p>Aucune dépression retenue.</p>{/each}
		{/if}
	</aside>
</div>

<style>
	.preview {
		position: fixed;
		inset: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 22rem;
		color: #153342;
		background: #fffdf8;
		font: 15px/1.45 system-ui;
	}
	.storm-map {
		min-height: 0;
		min-width: 0;
	}
	aside {
		padding: 1.2rem;
		overflow: auto;
		box-shadow: 0 0 16px #15334220;
		z-index: 1;
	}
	h1,
	h2 {
		font-weight: 700;
		font-size: 1.25rem;
	}
	h2 {
		font-size: 1rem;
		border-top: 1px solid #c6d5d9;
		padding-top: 1rem;
	}
	p,
	label,
	a {
		display: block;
		margin: 0.75rem 0;
	}
	a {
		text-decoration: underline;
		color: #00567b;
	}
	input,
	select {
		display: block;
		width: 100%;
		min-height: 44px;
		accent-color: #175c75;
	}
	button,
	input[type='file'],
	select {
		border: 1px solid #8a9ca2;
		border-radius: 6px;
		padding: 0.55rem;
		background: white;
		margin-top: 0.35rem;
	}
	.legend {
		display: flex;
		justify-content: space-between;
		font-size: 13px;
	}
	i {
		display: inline-block;
		width: 12px;
		height: 12px;
		border: 1px solid #506679;
		border-radius: 3px;
		margin-right: 4px;
	}
	@media (max-width: 720px) {
		.preview {
			grid-template-columns: 1fr;
			grid-template-rows: 45dvh 55dvh;
		}
		aside {
			padding: 1rem;
		}
	}
</style>
