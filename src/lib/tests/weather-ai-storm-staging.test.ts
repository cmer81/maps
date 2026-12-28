import { expect, test } from 'vitest';

import { isStormReview, syntheticProducts } from '../weather-ai/storm-staging';

test('isole la recette au domaine de la version de prévisualisation', () => {
	const review = 'https://8346163d-infoclimat-numeric.infoclimat.workers.dev';
	expect(isStormReview(review)).toBe(true);
	for (const host of [
		'https://infoclimat-numeric.infoclimat.workers.dev',
		'https://modeles.infoclimat.fr',
		review + '.example.org',
		'http://8346163d-infoclimat-numeric.infoclimat.workers.dev',
		'https://different-infoclimat-numeric.infoclimat.workers.dev'
	])
		expect(isStormReview(host)).toBe(false);
});

test('accepte exclusivement la paire fictive de test_replay, même avec un reçu cohérent', () => {
	const tracks = '66accd3e7e7cbb46a3b99bc97c908c17001ef2b4808ed4a6743a7828c0cd5b50';
	const wind = 'b0f3b8dc7aed29c9ab6b8ba70f7501abcec588d8a222247c8ecba88c8fbac2d9';
	expect(syntheticProducts(tracks, wind)).toBe(true);
	expect(syntheticProducts('0'.repeat(64), wind)).toBe(false);
	expect(syntheticProducts(tracks, '0'.repeat(64))).toBe(false);
});
