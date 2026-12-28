<script lang="ts">
	import { tick } from 'svelte';

	import {
		type StormRun,
		coneDecision,
		palette,
		phases,
		scale,
		stormLabel
	} from '$lib/weather-ai/storms';

	import StormConeLegend from './storm-cone-legend.svelte';

	let {
		run,
		hour = $bindable(),
		threshold
	}: { run: StormRun; hour: number; threshold: number } = $props();
	const approved = coneDecision();
	const endings: Record<string, string> = {
		filled: 'Le creux se comble',
		left_domain: 'Limite du domaine proche ou atteinte',
		lost: 'Centre perdu',
		end_of_fields: 'Fin de la prévision'
	};
	const number = (x: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
	const lead = $derived(run.leads[hour / 6 - 1]);
	// La grille indique des effectifs, sans identifier les membres de chaque maille.
	const cells = $derived.by(() => {
		const totals = [0, 0, 0, 0];
		for (const count of lead.members_above[threshold]) totals[count]++;
		return totals;
	});
	async function showLastCentre(last: number, button: HTMLButtonElement) {
		if (hour === last) return;
		hour = last;
		await tick();
		if (document.activeElement === button) button.scrollIntoView({ block: 'nearest' });
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (Le tableau agrandi défile au clavier.) -->
<div class="table-scroll" role="region" aria-label="Effectifs du vent" tabindex="0">
	<table class="wind">
		<caption>Mailles par nombre de membres à {threshold} km/h ou plus</caption>
		<thead
			><tr>
				{#each scale as color, i (color)}
					<th scope="col"><i style:background={color}></i>{i} sur 3</th>
				{/each}
			</tr></thead
		>
		<tbody
			><tr>
				{#each cells as count, i (i)}<td>{number(count)}</td>{/each}
			</tr></tbody
		>
	</table>
</div>
<div role="status">
	{#if cells[0] === lead.members_above[threshold].length}
		<p class="notice">Aucune maille n’atteint {threshold} km/h à +{hour} h.</p>
	{/if}
</div>
<p class="note">
	Vent disponible pour les {lead.members_available} membres, même après la fin d’un suivi. Grille de 1°,
	sans prévision de rafales locales.
</p>

{#each run.storms as storm, n (storm.storm_id)}
	{@const count = storm.presence[hour / 6]?.members ?? 0}
	<section aria-label={stormLabel(storm, n)}>
		<h2>
			{stormLabel(storm, n)}
			<span>{count} {count === 1 ? 'membre' : 'membres'} sur 3</span>
		</h2>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (Le tableau agrandi défile au clavier.) -->
		<div
			class="table-scroll"
			role="region"
			aria-label={'Suivi des centres · ' + stormLabel(storm, n)}
			tabindex="0"
		>
			<table>
				<caption>Membres situant le centre · échéance en heures</caption>
				<thead>
					<tr>
						{#each run.leads as l (l.lead_hours)}
							<th scope="col" aria-current={l.lead_hours === hour ? 'time' : undefined}
								>{l.lead_hours}</th
							>
						{/each}
					</tr>
				</thead>
				<tbody>
					<tr>
						{#each run.leads as l, i (l.lead_hours)}
							{@const value = storm.presence[i + 1]?.members ?? 0}
							<td
								class:current={l.lead_hours === hour}
								class:absent={!value}
								class:single={value === 1}>{value}</td
							>
						{/each}
					</tr>
				</tbody>
			</table>
		</div>
		{#if n === 0}
			<p class="note">
				Les points situent les centres à +{hour} h. Chaque trait s’arrête au dernier centre suivi.
			</p>
		{/if}
		{#if count < 2}
			<p class="notice">
				{count === 0 ? 'Aucun centre suivi' : 'Un seul centre suivi'} à +{hour} h. Deux membres au moins
				sont nécessaires pour un cône.
			</p>
		{:else if approved && run.withTable}
			<StormConeLegend cone={storm.cone} {hour} />
		{/if}
		{#each storm.members as member (member.member)}
			{@const point = member.track[hour / 6]}
			{@const last = member.track[member.track.length - 1].lead_hours}
			<div class="member">
				<h3>
					<span><i style:background={palette[member.member]}></i>M{member.member}</span>
					{#if point}
						{point.structure_label ? phases[point.structure_label] : 'structure indéterminée'}
						<strong>{number(point.mslp_min_hpa)} hPa</strong>
					{:else}Suivi terminé{/if}
				</h3>
				{#if point}
					<p>
						Centre à {number(point.lat)}° N · {number(Math.abs(point.lon))}° {point.lon < 0
							? 'O'
							: 'E'}
					</p>
					{#if point.max_wind10_kmh !== null}
						<p>Vent maximal dans un rayon de 1 000 km · {number(point.max_wind10_kmh)} km/h</p>
					{/if}
					{#if point.deepening_24h_hpa !== null}<p>
							Creusement en 24 h · {number(point.deepening_24h_hpa)} hPa
						</p>{/if}
				{/if}
				<div class="end">
					{#if last === 0}
						<span>À l’analyse uniquement</span>
					{:else}
						<button
							type="button"
							aria-disabled={hour === last}
							aria-label="Dernier centre à +{last} h pour M{member.member} · {stormLabel(storm, n)}"
							onclick={(event) => showLastCentre(last, event.currentTarget)}
							>Dernier centre à +{last} h</button
						>
					{/if}
					{#if !point || (member.end_reason === 'end_of_fields' && hour === last)}
						<span>{endings[member.end_reason]}</span>
					{/if}
				</div>
			</div>
		{/each}
	</section>
{:else}
	<p class="notice">Aucune dépression retenue sur ce cycle.</p>
{/each}

<style>
	.table-scroll {
		container-type: inline-size;
		overflow-x: auto;
	}
	table {
		width: 100%;
		border-spacing: 0;
		border-collapse: separate;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}
	caption,
	.note,
	.end {
		font-size: 0.85rem;
		color: #435b68;
	}
	caption {
		position: sticky;
		left: 0;
		max-width: 100cqi;
		text-align: left;
		padding-bottom: 0.4rem;
		text-wrap: balance;
	}
	th,
	td {
		padding: 0.2rem 0.18em;
		font-size: 0.8rem;
	}
	th {
		font-weight: 500;
	}
	td {
		font-weight: 700;
		background: #e4eff0;
	}
	td:first-child {
		border-radius: 5px 0 0 5px;
	}
	td:last-child {
		border-radius: 0 5px 5px 0;
	}
	.absent {
		background: #eef0ed;
		color: #56636b;
	}
	.single {
		background: #fff1d9;
		color: #673c11;
	}
	.current,
	th[aria-current] {
		color: white;
		background: #154e64;
	}
	th[aria-current] {
		border-radius: 5px 5px 0 0;
		font-weight: 700;
	}
	.wind td {
		font-size: 0.95rem;
	}
	i {
		display: inline-block;
		vertical-align: middle;
		width: 0.75rem;
		height: 0.75rem;
		border: 1px solid #506679;
		border-radius: 3px;
		margin-right: 0.25rem;
	}
	.note,
	.notice {
		margin-top: 0.5rem;
	}
	.notice {
		font-size: 0.875rem;
		border-left: 3px solid #985818;
		padding: 0.35rem 0.65rem;
		background: #fff1d9;
		color: #673c11;
	}
	section {
		border-top: 1px solid #c6d5d9;
		margin-top: 1rem;
		padding-top: 1rem;
	}
	h2,
	h3,
	.end {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.3rem 0.6rem;
	}
	h2 {
		font-size: 1.05rem;
		font-weight: 700;
		justify-content: space-between;
		margin: 0 0 0.45rem;
	}
	h2 span {
		font-size: 0.875rem;
		font-weight: 500;
	}
	h3 {
		font-weight: 400;
	}
	h3 i {
		border-radius: 50%;
	}
	h3 span {
		font-weight: 700;
		white-space: nowrap;
	}
	h3 strong {
		margin-left: auto;
	}
	.member {
		padding: 0.75rem 0 0.4rem;
		font-size: 0.875rem;
	}
	.member + .member {
		border-top: 1px dotted #acbec3;
	}
	.member p {
		margin-top: 0.25rem;
	}
	.end {
		align-items: center;
		justify-content: space-between;
	}
	button {
		min-height: 44px;
		scroll-margin-block: 0.4rem;
		cursor: pointer;
		color: #00567b;
		text-decoration: underline;
		text-underline-offset: 0.15em;
	}
	button:focus-visible,
	.table-scroll:focus-visible {
		outline: 2px solid #00567b;
		outline-offset: 2px;
	}
	button[aria-disabled='true'] {
		color: inherit;
		cursor: default;
		text-decoration: none;
	}
</style>
