/**
 * GalileoMark — the app mark (owner's galileo-logo-transparent.svg, 2026-12-28),
 * inlined as JSX so it rides along with the components (no network fetch, crisp
 * at any size). 200×200 viewBox, transparent: the shape lives in a mask and a
 * single rect colours it, so the fill follows --galileo-line-strong (white in
 * dark, the foreground ink in light) and the orbit renders at mask-grey
 * opacity. Sizing/padding is the consumer's job.
 *
 * Replaces the "LH" wordmark text in the sidebar band (also the traffic-light
 * gutter's resident in the merged desktop chrome).
 */
export function GalileoMark({ className = "" }: { className?: string }) {
	return (
		<svg viewBox="0 0 200 200" className={className} aria-hidden="true">
			<mask id="galileo-mark-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">
				<g transform="rotate(-30 100 100)">
					<ellipse cx="100" cy="100" rx="86" ry="34" fill="none" stroke="#8f9092" strokeWidth="6" />
					<circle cx="100" cy="100" r="48" fill="#fff" />
					<path d="M50 80Q100 96 150 80M50 112Q100 130 150 112" fill="none" stroke="#000" strokeWidth="7" />
					<circle cx="14" cy="100" r="11" fill="#fff" stroke="#000" strokeWidth="8" style={{ paintOrder: "stroke" }} />
					<circle cx="57" cy="129" r="11" fill="#fff" stroke="#000" strokeWidth="8" style={{ paintOrder: "stroke" }} />
					<circle cx="164" cy="79" r="11" fill="#fff" stroke="#000" strokeWidth="8" style={{ paintOrder: "stroke" }} />
					<circle cx="150" cy="128" r="19" fill="#000" />
					<circle cx="150" cy="128" r="11" fill="#000" stroke="#fff" strokeWidth="5" />
				</g>
			</mask>
			<rect width="200" height="200" fill="var(--galileo-line-strong)" mask="url(#galileo-mark-mask)" />
		</svg>
	);
}
