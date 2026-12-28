<script lang="ts">
	import {
		type ConeSections,
		coneAt,
		levels,
		lockedReason,
		strokes
	} from '$lib/weather-ai/storm-cones';

	let { cone, hour, wind = true }: { cone: ConeSections; hour: number; wind?: boolean } = $props();
	const entry = $derived(coneAt(cone, hour));
	const coord = (x: number) => Math.abs(x).toFixed(3).replace('.', ',');
	const km = (x: number) =>
		x > 0 && x < 0.1 ? '< 0,1' : x.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
</script>

{#if entry}
	<section aria-label="Cône de position">
		<strong>Cône de position · +{hour} h</strong>
		<div>
			{entry.valid_time.slice(0, 16).replace('T', ' ')} UTC · {entry.available_members} membres sur 3
		</div>
		<div>
			<i class="centre"></i>Centre {coord(entry.centre.lat)}° N · {coord(entry.centre.lon)}° {entry
				.centre.lon < 0
				? 'O'
				: 'E'}
		</div>
		{#each [...levels].reverse() as key (key)}
			<div class="level">
				<i class="line" class:outer={key === '0.90'} style:border-color={strokes[key]}></i>
				Niveau {key.replace('.', ',')} · {km(entry.radius_km[key])} km
				{#if entry.under_covered[key]}<strong class="warning">Sous-couverture mesurée</strong>{/if}
			</div>
		{/each}
		<small
			>Les traits indiquent l’incertitude sur la position du centre.{#if wind}
				Le fond coloré représente le vent à 10 m.{/if}</small
		>
	</section>
{:else if cone.available || cone.reason !== lockedReason}
	<section>
		Aucun cône à +{hour} h. Échéance non qualifiée, moins de deux membres ou centre hors du domaine.
	</section>
{/if}

<style>
	section {
		margin: 0.65rem 0;
		padding: 0.7rem 0.8rem;
		border: 1px solid #d6cfdb;
		border-radius: 8px;
		font-size: 0.875rem;
		background: #faf8fc;
		color: #292339;
	}
	i {
		display: inline-block;
		vertical-align: middle;
	}
	.centre {
		width: 0.75rem;
		height: 0.75rem;
		border-radius: 50%;
		border: 3px solid #20172d;
		background: white;
		margin-right: 0.15rem;
	}
	.line {
		width: 2.1rem;
		border-top: 3px solid;
		margin-right: 0.25rem;
	}
	.line.outer {
		border-top: 4px dashed;
	}
	.level {
		margin: 0.35rem 0;
	}
	.warning {
		display: block;
		color: #852648;
		margin-left: 2.65rem;
	}
	small {
		display: block;
		font-size: 0.8rem;
		line-height: 1.35;
	}
</style>
