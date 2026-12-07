import { describe, expect, it } from 'vitest';
import { escapeAttr, escapeHtml } from '../src/ui/escapeHtml';
import { renderTelemetryHtml, type TelemetryRenderData } from '../src/ui/telemetryPanel';

describe('escapeHtml and escapeAttr', () => {
  it('escapes XSS script payloads and all HTML special characters', () => {
    const xss = '<script>alert("xss")</script>';
    expect(escapeHtml(xss)).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(escapeAttr(xss)).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');

    expect(escapeHtml(`A & B 'single' "double" <tag>`)).toBe(
      'A &amp; B &#39;single&#39; &quot;double&quot; &lt;tag&gt;',
    );
    expect(escapeAttr(`" onclick="evil()`)).toBe('&quot; onclick=&quot;evil()');
  });

  it('handles null, undefined, numbers, and plain strings safely', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeAttr(null)).toBe('');
    expect(escapeAttr(undefined)).toBe('');
    expect(escapeHtml(0)).toBe('0');
    expect(escapeHtml(42)).toBe('42');
    expect(escapeAttr(3.14)).toBe('3.14');
    expect(escapeHtml('MU9191 虹桥T2')).toBe('MU9191 虹桥T2');
  });
});

describe('renderTelemetryHtml', () => {
  function createTelemetryData(
    overrides: Partial<TelemetryRenderData> = {},
  ): TelemetryRenderData {
    return {
      hourlyFlights: 34,
      taxiQueueCount: 3,
      hsrNextHourCount: 28,
      activeTransitCount: 19,
      t2Occupied: 14,
      t2Total: 42,
      t1Occupied: 5,
      t1Total: 15,
      remoteOccupied: 4,
      remoteTotal: 20,
      runwayFlow: 'NORTH_36',
      trackStates: Array.from({ length: 16 }, (_, idx) =>
        idx === 0 ? 'BOARDING' : idx === 1 ? 'ARRIVING' : idx === 2 ? 'DEPARTING' : 'IDLE',
      ),
      trackTrainNos: Array.from({ length: 16 }, (_, idx) => (idx === 0 ? 'G2' : '')),
      flightHistogram: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        dep: (hour % 5) + 1,
        arr: (hour % 4) + 1,
      })),
      hsrHistogram: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        count: (hour % 7) + 2,
      })),
      currentHour: 10,
      manualAtcMode: false,
      singleRunwayMode: false,
      ...overrides,
    };
  }

  it('renders 24 data-tide-hour columns and Mini ATC drill button IDs', () => {
    const html = renderTelemetryHtml(
      createTelemetryData({ currentHour: 14, manualAtcMode: true, singleRunwayMode: true }),
    );

    const hourMatches = [...html.matchAll(/data-tide-hour="(\d+)"/g)].map((m) => Number(m[1]));
    expect(hourMatches).toHaveLength(24);
    expect(hourMatches).toEqual(Array.from({ length: 24 }, (_, h) => h));

    expect(html).toContain('class="tide-col current"\n          data-tide-hour="14"');
    expect(html).toContain('id="btn-toggle-atc-mode"');
    expect(html).toContain('id="btn-toggle-single-rwy"');
    expect(html).toContain('aria-pressed="true"');
  });

  it('escapes malicious HTML/attribute injection in trackTrainNos', () => {
    const malicious = '<img src=x onerror=alert(1)>';
    const attrBreakout = 'G2" onmouseover="alert(2)';
    const trackTrainNos = Array.from({ length: 16 }, () => '');
    trackTrainNos[0] = malicious;
    trackTrainNos[1] = attrBreakout;

    const html = renderTelemetryHtml(createTelemetryData({ trackTrainNos }));

    expect(html).not.toContain('<img');
    expect(html).not.toContain('" onmouseover="');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('G2&quot; onmouseover=&quot;alert(2)');
  });
});
