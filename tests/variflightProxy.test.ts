import { describe, expect, it } from 'vitest';
import { parsePythonLiteral } from '../server/variflightProxy';

describe('parsePythonLiteral', () => {
  it('parses single-quoted Python dictionaries', () => {
    const parsed = parsePythonLiteral("{'code': 200, 'status': 'ok', 'airport': 'ZSSS'}");
    expect(parsed).toEqual({
      code: 200,
      status: 'ok',
      airport: 'ZSSS',
    });
  });

  it('parses double-quoted strings and escape sequences including \\n and \\u4e2d', () => {
    const parsed = parsePythonLiteral(
      '{"greeting": "hello\\nworld\\t\\r!", "cn": "\\u4e2d\\u56fd", "hex": "\\x41", "quote": "a\\"b\\\\c"}',
    );
    expect(parsed).toEqual({
      greeting: 'hello\nworld\t\r!',
      cn: '中国',
      hex: 'A',
      quote: 'a"b\\c',
    });
  });

  it('parses single-quoted strings with escaped single quotes and unicode', () => {
    const parsed = parsePythonLiteral("{'note': 'it\\'s \\u4e2d\\u6587'}");
    expect(parsed).toEqual({
      note: "it's 中文",
    });
  });

  it('parses Python True, False, and None literals', () => {
    const parsed = parsePythonLiteral("{'ok': True, 'delayed': False, 'gate': None}");
    expect(parsed).toEqual({
      ok: true,
      delayed: false,
      gate: null,
    });
  });

  it('parses negative numbers, floats, and scientific notation', () => {
    const parsed = parsePythonLiteral(
      "{'negInt': -42, 'negFloat': -3.14, 'sciPos': 1.5e3, 'sciNeg': 2.5E-2, 'sciPlus': -1e+4}",
    );
    expect(parsed).toEqual({
      negInt: -42,
      negFloat: -3.14,
      sciPos: 1500,
      sciNeg: 0.025,
      sciPlus: -10000,
    });
  });

  it('parses deeply nested lists and dictionaries', () => {
    const src = `
      {
        'code': 0,
        'data': [
          {
            'FlightNo': 'MU9191',
            'tags': ['C919', 'SHA', 'TFU'],
            'meta': {'onTime': True, 'delay': None, 'age': 2.5},
          },
          [],
          {},
        ],
      }
    `;
    expect(parsePythonLiteral(src)).toEqual({
      code: 0,
      data: [
        {
          FlightNo: 'MU9191',
          tags: ['C919', 'SHA', 'TFU'],
          meta: { onTime: true, delay: null, age: 2.5 },
        },
        [],
        {},
      ],
    });
  });

  it('handles trailing commas in both lists and dictionaries', () => {
    expect(parsePythonLiteral('[1, 2, 3,]')).toEqual([1, 2, 3]);
    expect(parsePythonLiteral("{'a': [True, False,], 'b': None,}")).toEqual({
      a: [true, false],
      b: null,
    });
  });

  it('throws on invalid Python literal syntax', () => {
    expect(() => parsePythonLiteral('')).toThrow();
    expect(() => parsePythonLiteral('   \n\t  ')).toThrow();
    expect(() => parsePythonLiteral('undefined')).toThrow();
    expect(() => parsePythonLiteral("{'a' 1}")).toThrow();
    expect(() => parsePythonLiteral("{'a': 1 'b': 2}")).toThrow();
    expect(() => parsePythonLiteral('[1 2]')).toThrow();
    expect(() => parsePythonLiteral("{'a': unknown_ident}")).toThrow();
  });
});
