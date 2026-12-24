// Distances et contours WGS84 en km (formules directe et inverse de Vincenty).
// L'inverse ne porte que sur le domaine européen, sans points antipodaux.
import { unwrapLongitudes } from './tracks';

export type Position = { lat: number; lon: number };

const rad = Math.PI / 180;
const f = 1 / 298.257223563;
const b = 6378.137 * (1 - f);
const reduced = (lat: number) => Math.atan((1 - f) * Math.tan(lat * rad));

function series(cosSqAlpha: number) {
	const u = (cosSqAlpha * f * (2 - f)) / (1 - f) ** 2;
	const A = 1 + (u / 16384) * (4096 + u * (-768 + u * (320 - 175 * u)));
	const B = (u / 1024) * (256 + u * (-128 + u * (74 - 47 * u)));
	const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
	return { A, B, C };
}

function delta(sigma: number, mid: number, B: number) {
	const s = Math.sin(sigma),
		c = Math.cos(sigma);
	return (
		B *
		s *
		(mid +
			(B / 4) * (c * (2 * mid ** 2 - 1) - (B / 6) * mid * (4 * s ** 2 - 3) * (4 * mid ** 2 - 3)))
	);
}

function longitude(sigma: number, mid: number, C: number, sinAlpha: number) {
	return (
		(1 - C) *
		f *
		sinAlpha *
		(sigma + C * Math.sin(sigma) * (mid + C * Math.cos(sigma) * (2 * mid ** 2 - 1)))
	);
}

function distance(p: Position, q: Position) {
	const u = reduced(p.lat),
		v = reduced(q.lat);
	const su = Math.sin(u),
		cu = Math.cos(u),
		sv = Math.sin(v),
		cv = Math.cos(v);
	const L = (q.lon - p.lon) * rad;
	let lambda = L;
	for (let k = 0; k < 16; k++) {
		const s = Math.sin(lambda),
			c = Math.cos(lambda);
		const sinSigma = Math.hypot(cv * s, cu * sv - su * cv * c);
		if (sinSigma === 0) return 0;
		const cosSigma = su * sv + cu * cv * c;
		const sigma = Math.atan2(sinSigma, cosSigma);
		const sinAlpha = (cu * cv * s) / sinSigma,
			cosSqAlpha = 1 - sinAlpha ** 2;
		const mid = cosSigma - (2 * su * sv) / cosSqAlpha;
		const { A, B, C } = series(cosSqAlpha);
		const next = L + longitude(sigma, mid, C, sinAlpha);
		if (Math.abs(next - lambda) < 1e-14) return b * A * (sigma - delta(sigma, mid, B));
		lambda = next;
	}
	throw new Error('Distance WGS84 indéterminée');
}

// Même barycentre sphérique et même plancher que calibration.member_summary.
export function memberCentre(points: Position[]) {
	// Des points confondus ont exactement ce centre, y compris sur la borne du domaine.
	const first = points[0];
	if (points.every((p) => p.lat === first.lat && p.lon === first.lon)) {
		return { centre: { lat: first.lat, lon: first.lon }, scale: 50 };
	}
	let x = 0,
		y = 0,
		z = 0;
	for (const { lat, lon } of points) {
		const lambda = (((lon + 180) % 360) - 180) * rad;
		x += Math.cos(lat * rad) * Math.cos(lambda);
		y += Math.cos(lat * rad) * Math.sin(lambda);
		z += Math.sin(lat * rad);
	}
	const n = points.length,
		deg = 180 / Math.PI;
	const centre = {
		lat: Math.atan2(z / n, Math.hypot(x / n, y / n)) * deg,
		lon: ((Math.atan2(y / n, x / n) * deg + 180) % 360) - 180
	};
	const rms = Math.sqrt(
		points.reduce((sum, p) => sum + distance(p, centre) ** 2, 0) / points.length
	);
	return { centre, scale: Math.max(50, rms) };
}

function destination({ lat, lon }: Position, radius: number, bearing: number) {
	const u = reduced(lat),
		su = Math.sin(u),
		cu = Math.cos(u);
	const cos = Math.cos(bearing),
		sin = Math.sin(bearing);
	const sinAlpha = cu * sin,
		sigma1 = Math.atan2(Math.tan(u), cos);
	const { A, B, C } = series(1 - sinAlpha ** 2);
	const arc = radius / (b * A);
	let sigma = arc;
	for (let i = 0; i < 8; i++) {
		const next = arc + delta(sigma, Math.cos(2 * sigma1 + sigma), B);
		if (Math.abs(next - sigma) < 1e-14) break;
		sigma = next;
	}
	const s = Math.sin(sigma),
		c = Math.cos(sigma);
	const phi = Math.atan2(
		su * c + cu * s * cos,
		(1 - f) * Math.hypot(sinAlpha, su * s - cu * c * cos)
	);
	const lambda = Math.atan2(s * sin, cu * c - su * s * cos);
	const L = lambda - longitude(sigma, Math.cos(2 * sigma1 + sigma), C, sinAlpha);
	return { lat: phi / rad, lon: lon + L / rad };
}

export function contour(centre: Position, radius: number) {
	const points = Array.from({ length: 144 }, (_, i) =>
		destination(centre, radius, (2 * Math.PI * i) / 144)
	);
	points.push(points[0]);
	const lons = unwrapLongitudes(points.map((p) => p.lon));
	return points.map((p, i) => [lons[i], p.lat]);
}
