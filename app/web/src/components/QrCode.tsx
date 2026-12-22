// Draws a QR code. The pattern is worked out here in the browser (the
// library is part of the app, nothing is fetched from another website), and
// drawn as a vector picture, so it stays sharp at any size and on paper.
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

/** White space a scanner needs around the pattern, in squares. The QR standard asks for four. */
const QUIET_ZONE = 4;

/** The pattern for a text: a grid of true (dark) and false (light) squares. */
export function qrMatrix(text: string): boolean[][] {
  // "M" lets a scanner still read the code when about 15% of it is hidden
  // by a scratch or by glare on a phone screen.
  const qr = qrcode(0, 'M');
  // Capitals, digits and a few signs take less room in a QR code, which
  // gives fewer and larger squares that are easier to scan.
  qr.addData(text, /^[0-9A-Z $%*+\-./:]*$/.test(text) ? 'Alphanumeric' : 'Byte');
  qr.make();
  const size = qr.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => qr.isDark(row, column)));
}

/**
 * `label` says what the code is for. A screen reader reads it in place of
 * the picture, so it should not repeat the text inside the code.
 */
export function QrCode({ value, label, className = '' }: { value: string; label: string; className?: string }) {
  const { path, size } = useMemo(() => {
    const matrix = qrMatrix(value);
    const squares: string[] = [];
    matrix.forEach((row, y) => row.forEach((dark, x) => dark && squares.push(`M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`)));
    return { path: squares.join(''), size: matrix.length + QUIET_ZONE * 2 };
  }, [value]);
  return (
    // Always black on white, whatever colours the page has: scanners need the contrast.
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className={className}>
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
