<script lang="ts">
	import { onMount } from 'svelte';

	import { type GeoJSONSource, Map, type StyleSpecification, setWorkerUrl } from 'maplibre-gl';
	import worker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import 'maplibre-gl/dist/maplibre-gl.css';

	import style from '$lib/basemap/minimal-light.json';
	import {
		type StormRun,
		frame,
		mention,
		palette,
		phases,
		readStorms,
		scale
	} from '$lib/weather-ai/storms';

	let target: HTMLDivElement;
	let source = $state.raw<GeoJSONSource>();
	let run = $state.raw<StormRun>();
	let hour = $state(6);
	let threshold = $state(80);
	let error = $state('');
	let pending = 0;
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
				filter: ['==', ['geometry-type'], 'LineString'],
				paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [2, 1] }
			});
			map.addLayer({
				id: 'centres',
				type: 'circle',
				source: 'storms',
				filter: ['==', ['geometry-type'], 'Point'],
				paint: {
					'circle-color': ['get', 'color'],
					'circle-radius': 6,
					'circle-stroke-width': 2,
					'circle-stroke-color': 'white'
				}
			});
			source = map.getSource<GeoJSONSource>('storms');
		});
		return () => {
			pending++;
			map.remove();
		};
	});
	$effect(() => {
		source?.setData(
			run ? frame(run, hour, threshold) : { type: 'FeatureCollection', features: [] }
		);
	});
	async function open(files: FileList | null) {
		const id = ++pending;
		run = undefined;
		error = '';
		try {
			const list = Array.from(files ?? []);
			const tracks = list.find((f) => f.name === 'storms.json'),
				wind = list.find((f) => f.name === 'wind.json');
			if (!tracks || !wind || list.length !== 2 || tracks.size > 500000 || wind.size > 1000000)
				throw new Error();
			const next = await readStorms(await tracks.text(), new Uint8Array(await wind.arrayBuffer()));
			if (id === pending) {
				hour = 6;
				run = next;
			}
		} catch {
			if (id === pending)
				error = 'Sélectionnez ensemble storms.json et wind.json du même cycle privé complet.';
		}
	}
</script>

<div class="preview">
	<div class="storm-map" bind:this={target}></div>
	<aside>
		<h1>Dépressions européennes</h1>
		<p>Recette privée · Aucun cône qualifié</p>
		<a href="https://vigilance.meteofrance.fr/" target="_blank" rel="noreferrer">{mention}</a>
		<label
			>Fichiers locaux · storms.json et wind.json
			<input
				type="file"
				multiple
				accept=".json"
				onchange={(e) => open(e.currentTarget.files)}
			/></label
		>
		{#if error}<p role="alert">{error}</p>{/if}
		{#if run}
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
				<h2>Dépression {n + 1} · {storm.members.filter((m) => m.track[hour / 6]).length} sur 3</h2>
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
