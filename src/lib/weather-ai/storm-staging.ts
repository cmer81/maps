// La recette de la PR accepte uniquement le jeu synthétique de Weather AI.
export function isStormReview(origin: string) {
	return /^https:\/\/[a-f0-9]{8}-infoclimat-numeric\.infoclimat\.workers\.dev$/.test(origin);
}

export function syntheticProducts(tracks: string, wind: string) {
	return (
		tracks === '66accd3e7e7cbb46a3b99bc97c908c17001ef2b4808ed4a6743a7828c0cd5b50' &&
		wind === 'b0f3b8dc7aed29c9ab6b8ba70f7501abcec588d8a222247c8ecba88c8fbac2d9'
	);
}
