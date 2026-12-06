import { AIRCRAFT_SPECS } from '../data/airlines';
import type { AircraftState } from '../data/provider';

export function drawAircraft(
  ctx: CanvasRenderingContext2D,
  ac: AircraftState,
  zoom: number,
  isDark: boolean,
  isSelected: boolean,
  timeSec: number,
): void {
  const spec = AIRCRAFT_SPECS[ac.model];
  const halfLen = spec.lengthM * 0.52;
  const halfSpan = spec.wingspanM * 0.52;
  const fuselageRadius = spec.isWidebody ? 3.2 : spec.code === 'G650' ? 1.85 : 2.15;

  const rad = (ac.heading * Math.PI) / 180;
  const altScale = 1 + Math.min(0.42, ac.altitudeFt / 3200);
  const shadowOffset = 4 + Math.min(45, ac.altitudeFt * 0.045);

  ctx.save();

  // 1. Altitude-offset drop shadow (world space offset SE)
  ctx.save();
  ctx.translate(ac.x + shadowOffset, ac.y - shadowOffset);
  ctx.scale(1, -1);
  ctx.rotate(rad);
  ctx.scale(altScale * 0.96, altScale * 0.96);
  ctx.fillStyle = isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.24)';
  drawSilhouettePath(ctx, halfLen, halfSpan, fuselageRadius);
  ctx.fill();
  ctx.restore();

  // 2. Aircraft body
  ctx.translate(ac.x, ac.y);
  ctx.scale(1, -1);
  ctx.rotate(rad);
  ctx.scale(altScale, altScale);

  // Night / dusk landing light cone when moving or airborne
  if (
    isDark &&
    (ac.phase === 'APPROACH' ||
      ac.phase === 'LANDING_ROLL' ||
      ac.phase === 'TAKEOFF' ||
      ac.phase === 'CLIMB_OUT' ||
      ac.phase === 'TAXI_IN' ||
      ac.phase === 'TAXI_OUT')
  ) {
    const beamLen = ac.phase === 'APPROACH' || ac.phase === 'TAKEOFF' ? 160 : 58;
    const grad = ctx.createLinearGradient(0, -halfLen * 0.9, 0, -halfLen - beamLen);
    grad.addColorStop(0, 'rgba(254, 249, 195, 0.42)');
    grad.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-2, -halfLen * 0.9);
    ctx.lineTo(-beamLen * 0.28, -halfLen - beamLen);
    ctx.lineTo(beamLen * 0.28, -halfLen - beamLen);
    ctx.lineTo(2, -halfLen * 0.9);
    ctx.closePath();
    ctx.fill();
  }

  // Selection or special livery highlight ring
  if (isSelected) {
    ctx.strokeStyle = ac.isC919Special ? '#F59E0B' : '#38BDF8';
    ctx.lineWidth = Math.max(1.5, 2.2 / zoom);
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(halfLen, halfSpan) + 9, 0, Math.PI * 2);
    ctx.stroke();
  } else if (ac.isC919Special || ac.specialLivery === 'MU_CIIE' || ac.specialLivery === 'MU_DISNEY') {
    ctx.strokeStyle =
      ac.specialLivery === 'MU_DISNEY'
        ? 'rgba(168, 85, 247, 0.6)'
        : ac.specialLivery === 'MU_CIIE'
          ? 'rgba(236, 72, 153, 0.6)'
          : 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = Math.max(1, 1.4 / zoom);
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(halfLen, halfSpan) + 6, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Swept wings
  const wingRootY = spec.rearEngine ? -halfLen * 0.04 : -halfLen * 0.14;
  const wingTipY = spec.rearEngine ? halfLen * 0.36 : halfLen * 0.34;
  const chordRoot = halfLen * 0.34;
  const chordTip = halfLen * 0.13;

  ctx.fillStyle = ac.specialLivery === 'MU_DISNEY' ? '#DBEAFE' : '#E2E8F0';
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.lineWidth = 0.6;

  // Left & right main wings
  ctx.beginPath();
  ctx.moveTo(-fuselageRadius * 0.7, wingRootY);
  ctx.lineTo(-halfSpan, wingTipY);
  ctx.lineTo(-halfSpan, wingTipY + chordTip);
  ctx.lineTo(-fuselageRadius * 0.7, wingRootY + chordRoot);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(fuselageRadius * 0.7, wingRootY);
  ctx.lineTo(halfSpan, wingTipY);
  ctx.lineTo(halfSpan, wingTipY + chordTip);
  ctx.lineTo(fuselageRadius * 0.7, wingRootY + chordRoot);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Winglets / sharklets
  ctx.fillStyle = ac.airline.tailAccent;
  ctx.fillRect(-halfSpan - 0.8, wingTipY, 1.2, chordTip);
  ctx.fillRect(halfSpan - 0.4, wingTipY, 1.2, chordTip);

  // Twin engines: rear fuselage mounted (C909 / G650) vs underwing
  if (spec.rearEngine) {
    const rearX = fuselageRadius + 1.4;
    const rearY = halfLen * 0.44;
    ctx.fillStyle = ac.specialLivery === 'BIZJET' ? '#D4AF37' : '#475569';
    ctx.fillRect(-rearX - 0.9, rearY, 1.8, 4.4);
    ctx.fillRect(rearX - 0.9, rearY, 1.8, 4.4);
  } else {
    const engX = halfSpan * 0.37;
    const engY = wingRootY + 1.2;
    const engW = spec.isWidebody ? 2.6 : 1.8;
    const engH = spec.isWidebody ? 6.2 : 4.6;
    ctx.fillStyle = ac.airline.iata === '9C' ? '#008C45' : '#475569';
    ctx.fillRect(-engX - engW / 2, engY, engW, engH);
    ctx.fillRect(engX - engW / 2, engY, engW, engH);
  }

  // Horizontal stabilizers (T-tail slightly higher on rear-engine aircraft)
  const stabSpan = halfSpan * 0.36;
  const stabY = spec.rearEngine ? halfLen * 0.78 : halfLen * 0.72;
  ctx.fillStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(-fuselageRadius * 0.5, stabY);
  ctx.lineTo(-stabSpan, stabY + halfLen * 0.17);
  ctx.lineTo(-stabSpan, stabY + halfLen * 0.24);
  ctx.lineTo(0, stabY + halfLen * 0.14);
  ctx.lineTo(stabSpan, stabY + halfLen * 0.24);
  ctx.lineTo(stabSpan, stabY + halfLen * 0.17);
  ctx.lineTo(fuselageRadius * 0.5, stabY);
  ctx.closePath();
  ctx.fill();

  // Fuselage base color
  let bodyColor = ac.airline.fuselageColor;
  if (ac.specialLivery === 'MU_DISNEY') bodyColor = '#EFF6FF';
  else if (ac.specialLivery === 'MU_CIIE') bodyColor = '#F1F5F9';
  else if (ac.specialLivery === 'HO_PEONY') bodyColor = '#FFF1F2';

  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.38)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.ellipse(0, 0, fuselageRadius, halfLen, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Airline & Special Livery fuselage patterns
  if (ac.specialLivery === 'C919_FIRST' || ac.isC919Special) {
    ctx.fillStyle = '#0B3A82';
    ctx.fillRect(-fuselageRadius * 0.4, -halfLen * 0.55, fuselageRadius * 0.8, halfLen * 0.9);
    ctx.fillStyle = '#10B981';
    ctx.fillRect(-fuselageRadius * 0.25, halfLen * 0.15, fuselageRadius * 0.5, halfLen * 0.5);
  } else if (ac.specialLivery === 'MU_CIIE') {
    // Deep blue + CIIE rose/gold ribbon
    ctx.fillStyle = '#1E3A8A';
    ctx.fillRect(-fuselageRadius * 0.52, -halfLen * 0.5, fuselageRadius * 1.04, halfLen * 0.72);
    ctx.fillStyle = '#EC4899';
    ctx.fillRect(-fuselageRadius * 0.38, halfLen * 0.12, fuselageRadius * 0.76, halfLen * 0.55);
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(-fuselageRadius * 0.15, -halfLen * 0.25, fuselageRadius * 0.3, halfLen * 0.7);
  } else if (ac.specialLivery === 'MU_DISNEY') {
    // Sky-blue & lavender-pink theme
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(-fuselageRadius * 0.48, -halfLen * 0.45, fuselageRadius * 0.96, halfLen * 0.65);
    ctx.fillStyle = '#A855F7';
    ctx.fillRect(-fuselageRadius * 0.36, halfLen * 0.15, fuselageRadius * 0.72, halfLen * 0.45);
  } else if (ac.specialLivery === 'HO_PEONY' || ac.airline.iata === 'HO') {
    ctx.fillStyle = '#9D174D';
    ctx.fillRect(-fuselageRadius * 0.48, halfLen * 0.05, fuselageRadius * 0.96, halfLen * 0.65);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(-fuselageRadius * 0.2, -halfLen * 0.35, fuselageRadius * 0.4, halfLen * 0.45);
  } else if (ac.specialLivery === 'BIZJET' || ac.airline.iata === 'BJ') {
    ctx.fillStyle = '#D4AF37';
    ctx.fillRect(-fuselageRadius * 0.26, -halfLen * 0.65, fuselageRadius * 0.52, halfLen * 1.25);
  } else {
    ctx.fillStyle = ac.airline.stripeColor;
    ctx.fillRect(-fuselageRadius * 0.32, -halfLen * 0.35, fuselageRadius * 0.64, halfLen * 0.95);
  }

  // Cockpit windshield
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(0, -halfLen * 0.78, fuselageRadius * 0.58, Math.PI * 1.1, Math.PI * 1.9);
  ctx.fill();

  // Vertical tailfin livery
  ctx.fillStyle = ac.airline.tailPrimary;
  ctx.fillRect(-0.85, halfLen * 0.58, 1.7, halfLen * 0.4);
  ctx.fillStyle =
    ac.specialLivery === 'MU_CIIE'
      ? '#EC4899'
      : ac.specialLivery === 'MU_DISNEY'
        ? '#38BDF8'
        : ac.airline.tailAccent;
  ctx.fillRect(-0.85, halfLen * 0.72, 1.7, halfLen * 0.22);

  // Navigation & Strobe lights
  if (ac.phase !== 'PARKED') {
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(-halfSpan, wingTipY + 1, 1.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#22C55E';
    ctx.beginPath();
    ctx.arc(halfSpan, wingTipY + 1, 1.3, 0, Math.PI * 2);
    ctx.fill();

    const pulse = (timeSec * 1.8 + ac.x * 0.01) % 1;
    if (pulse < 0.12) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, halfLen * 0.92, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Draw a miniature orange/yellow pushback tug attached to the aircraft's nose gear
 * during PUSHBACK phase.
 */
export function drawPushbackTug(
  ctx: CanvasRenderingContext2D,
  ac: AircraftState,
  timeSec: number,
): void {
  if (ac.phase !== 'PUSHBACK') return;
  const spec = AIRCRAFT_SPECS[ac.model];
  const noseOffset = spec.lengthM * 0.52 + 4.5;
  const rad = (ac.heading * Math.PI) / 180;

  ctx.save();
  ctx.translate(ac.x, ac.y);
  ctx.scale(1, -1);
  ctx.rotate(rad);

  // Towbar
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -spec.lengthM * 0.48);
  ctx.lineTo(0, -noseOffset - 1);
  ctx.stroke();

  // Tug body
  ctx.fillStyle = '#F59E0B';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 0.6;
  ctx.fillRect(-2.4, -noseOffset - 6.5, 4.8, 6.2);
  ctx.strokeRect(-2.4, -noseOffset - 6.5, 4.8, 6.2);

  // Flashing amber roof beacon
  if (Math.sin(timeSec * 10) > 0) {
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.arc(0, -noseOffset - 3.5, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawSilhouettePath(
  ctx: CanvasRenderingContext2D,
  halfLen: number,
  halfSpan: number,
  fuselageRadius: number,
): void {
  const wingRootY = -halfLen * 0.14;
  const wingTipY = halfLen * 0.34;
  const chordRoot = halfLen * 0.34;
  const chordTip = halfLen * 0.13;

  ctx.beginPath();
  ctx.ellipse(0, 0, fuselageRadius, halfLen, 0, 0, Math.PI * 2);
  ctx.moveTo(-fuselageRadius * 0.7, wingRootY);
  ctx.lineTo(-halfSpan, wingTipY);
  ctx.lineTo(-halfSpan, wingTipY + chordTip);
  ctx.lineTo(-fuselageRadius * 0.7, wingRootY + chordRoot);
  ctx.closePath();

  ctx.moveTo(fuselageRadius * 0.7, wingRootY);
  ctx.lineTo(halfSpan, wingTipY);
  ctx.lineTo(halfSpan, wingTipY + chordTip);
  ctx.lineTo(fuselageRadius * 0.7, wingRootY + chordRoot);
  ctx.closePath();
}
