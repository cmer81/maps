<script lang="ts">
	import { onMount } from 'svelte';

	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { type GeoJSONSource, Map, type StyleSpecification, setWorkerUrl } from 'maplibre-gl';
	import worker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import 'maplibre-gl/dist/maplibre-gl.css';

	import style from '$lib/basemap/minimal-light.json';
	import { stormStyles } from '$lib/weather-ai/storm-render';
	import {
		type StormRun,
		coneDecision,
		frame,
		localDepositName,
		mention,
		stormSelection
	} from '$lib/weather-ai/storms';

	import StormReadout from './storm-readout.svelte';

	let target: HTMLDivElement;
	let picker: HTMLInputElement;
	let remove = $state.raw<HTMLButtonElement>();
	let ready = $state.raw<Map>();
	let generation = 0;
	let run = $state.raw<StormRun>();
	let hour = $state(6);
	let threshold = $state(80);
	let status = $state('idle');
	let panelHeight = $state(0);
	let timelineHeight = $state(0);
	// Garder au moins deux tiers du panneau pour la lecture, même si le texte est agrandi.
	const stickyTimeline = $derived(!!run && timelineHeight * 3 <= panelHeight);
	const approved = coneDecision();
	const receipt = import.meta.env.DEV && localDepositName();
	const depositHint = receipt
		? 'Dépôt Gold privé sans cônes · storms.json, part-0.json et ' + receipt
		: '';
	const stamp = new Intl.DateTimeFormat('fr-FR', {
		timeZone: 'UTC',
		dateStyle: 'medium',
		timeStyle: 'short'
	});
	const date = (value: string) => stamp.format(new Date(value)) + ' UTC';
	const selection = stormSelection((next, state) => {
		if (state === 'error' && document.activeElement === remove) picker.focus();
		run = next;
		status = state;
		hour = 6;
	});
	function clear() {
		selection.clear();
		picker.focus();
	}
	onMount(() => {
		setWorkerUrl(worker);
		const map = new Map({
			container: target,
			style: style as StyleSpecification,
			center: [-4, 49],
			zoom: 3
		});
		map.on('load', () => {
			ready = map;
		});
		return () => {
			selection.clear();
			ready = undefined;
			map.remove();
		};
	});
	$effect(() => {
		const map = ready;
		const current = run;
		if (!map || !current) return;
		// Écarter les anciennes tuiles dès le retrait, sans attendre le worker de setData.
		const id = 'storms-' + ++generation;
		const layers = stormStyles(id, !!approved);
		map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
		for (const layer of layers) map.addLayer(layer);
		const source = map.getSource<GeoJSONSource>(id);
		$effect(() => {
			void source?.setData(frame(current, hour, threshold));
		});
		return () => {
			if (map !== ready) return;
			for (const layer of layers) map.removeLayer(layer.id);
			map.removeSource(id);
		};
	});
</script>

<div class="preview">
	<div class="storm-map" bind:this={target}></div>
	<aside
		aria-label="Lecture du cycle privé"
		bind:clientHeight={panelHeight}
		style:scroll-padding-top={stickyTimeline ? `calc(${timelineHeight}px + 0.5rem)` : '0.5rem'}
	>
		<h1>Dépressions européennes</h1>
		{#if import.meta.env.WAI_STORM_STAGING}
			<p><strong>Simulation sur données fictives</strong> · Aucune prévision réelle</p>
		{:else}
			<p>
				Rejeu privé · {run?.withTable ? 'Table extratropicale vérifiée' : 'Aucun cône qualifié'}
			</p>
		{/if}
		<a href="https://vigilance.meteofrance.fr/" target="_blank" rel="noreferrer">{mention}</a>
		<div class="files">
			<label class="picker">
				{run || status === 'reading'
					? 'Changer de cycle'
					: approved
						? 'Choisir les fichiers locaux'
						: 'Choisir les trois fichiers locaux'}
				<input
					bind:this={picker}
					type="file"
					multiple
					accept=".json"
					onchange={(e) => {
						const files = Array.from(e.currentTarget.files ?? []);
						e.currentTarget.value = '';
						void selection.open(files);
					}}
				/>
			</label>
			{#if run || status === 'reading'}
				<button bind:this={remove} type="button" onclick={clear}>Retirer les deux couches</button>
			{/if}
		</div>
		{#if status === 'reading'}
			<p role="status">Vérification des fichiers en cours. Les deux couches sont masquées.</p>
		{:else if status === 'error'}
			<p role="alert">Fichiers incomplets ou incompatibles. Les deux couches sont masquées.</p>
		{/if}
		{#if run}
			{@const valid = run.leads[hour / 6 - 1].valid_time}
			<p>Cycle du {date(run.init)}</p>
			<div class="timeline" class:sticky={stickyTimeline} bind:offsetHeight={timelineHeight}>
				<div class="validity" aria-live="polite" aria-atomic="true">
					<time datetime={valid}>{date(valid)}</time><strong>+{hour} h</strong>
				</div>
				<div class="scrub">
					<button
						type="button"
						aria-label="Échéance précédente"
						disabled={hour === 6}
						onclick={() => (hour -= 6)}><ChevronLeft size={20} aria-hidden="true" /></button
					>
					<input
						type="range"
						min="6"
						max="72"
						step="6"
						bind:value={hour}
						aria-label="Échéance"
						aria-valuetext={`+${hour} h, ${date(valid)}`}
					/>
					<button
						type="button"
						aria-label="Échéance suivante"
						disabled={hour === 72}
						onclick={() => (hour += 6)}><ChevronRight size={20} aria-hidden="true" /></button
					>
				</div>
			</div>
			<label class="threshold">
				Vent instantané à 10 m
				<select bind:value={threshold}>
					{#each [60, 80, 100] as value (value)}
						<option {value}>≥ {value} km/h</option>
					{/each}
				</select>
			</label>
			<StormReadout {run} bind:hour {threshold} />
		{:else}
			<p>
				Cycle CPU · storms.json, wind.json et report.json<br />Miroir Gold · storms.json,
				part-0.json et le reçu .private.json du cycle
				{#if approved}<br />Pour les cônes de ces deux formats, joindre extratropical-cones-v1.json.{/if}
				{#if depositHint}<br />{depositHint}{/if}
			</p>
		{/if}
	</aside>
</div>

<style>
	.preview {
		position: fixed;
		inset: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 24rem;
		color-scheme: light;
		color: #153342;
		background: #fffdf8;
		font: 15px/1.45 system-ui;
	}
	.storm-map,
	aside {
		min-width: 0;
		min-height: 0;
	}
	aside {
		padding: 0 1.2rem 1.2rem;
		overflow: auto;
		box-shadow: 0 0 16px #15334220;
		z-index: 1;
	}
	h1 {
		padding-top: 1rem;
		font-weight: 700;
		font-size: 1.25rem;
	}
	p,
	a {
		display: block;
		margin: 0.55rem 0;
		font-size: 0.875rem;
	}
	a {
		text-decoration: underline;
		text-underline-offset: 0.15em;
		color: #00567b;
	}
	.files,
	.scrub,
	.threshold,
	.validity {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.files,
	.threshold,
	.validity {
		flex-wrap: wrap;
	}
	.files,
	.threshold {
		margin: 0.75rem 0;
	}
	.files {
		font-size: 0.875rem;
	}
	.picker,
	button,
	select {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		border: 1px solid #8199a4;
		border-radius: 6px;
		padding: 0.4rem 0.6rem;
		background: white;
		cursor: pointer;
	}
	.files > * {
		flex: auto;
	}
	.picker {
		position: relative;
		overflow: hidden;
		color: white;
		background: #154e64;
		border-color: #154e64;
	}
	input[type='file'] {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
	}
	.picker:focus-within,
	button:focus-visible,
	select:focus-visible,
	input[type='range']:focus-visible {
		outline: 2px solid #00567b;
		outline-offset: 3px;
	}
	.timeline.sticky {
		position: sticky;
		top: 0;
		z-index: 1;
	}
	.timeline {
		padding: 0.6rem 0;
		border-block: 1px solid #c6d5d9;
		background: #fffdf8;
	}
	.validity,
	.threshold {
		font-weight: 600;
	}
	.validity {
		font-variant-numeric: tabular-nums;
		margin-bottom: 0.35rem;
	}
	.validity strong {
		color: #00567b;
	}
	.scrub button {
		width: 44px;
		flex-shrink: 0;
	}
	button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	input[type='range'] {
		flex: 1;
		min-height: 44px;
		min-width: 0;
		accent-color: #175c75;
		cursor: pointer;
	}
	@media (max-width: 599px), (max-width: 720px) and (orientation: portrait) {
		.preview {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: 40dvh minmax(0, 1fr);
		}
		aside {
			padding: 0 0.9rem max(0.9rem, env(safe-area-inset-bottom));
		}
	}
</style>
