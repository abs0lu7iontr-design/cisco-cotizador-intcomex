import { afterEach, expect, it, vi } from 'vitest';
import { fetchDailyOfficialChileanRates } from '../../src/core/chileanExchangeRateService';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('abandona un cuerpo HTTP bloqueado y usa el siguiente proveedor', async () => {
  vi.useFakeTimers();
  const signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    signals.push(init.signal!);
    if (url.includes('mindicador')) return new Response(new ReadableStream());
    return Response.json({ dolar: { valor: 953, fecha: '2026-12-18' }, uf: { valor: 41000 } });
  }));
  const result = fetchDailyOfficialChileanRates(true);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(signals[0].aborted).toBe(true);
  expect(await result).toMatchObject({ dolarObservadoOficial: 953, ufOficialClp: 41000 });
  expect(signals).toHaveLength(2);
});

it('vuelve a la caché al vencer el presupuesto global', async () => {
  vi.useFakeTimers();
  const cache = { dolarObservadoOficial: 913, dolarAplicadoClp: 913, ufOficialClp: 41020, fetchedDayKey: '2026-10-01' };
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(cache) });
  const fetchMock = vi.fn(async () => new Response(new ReadableStream()));
  vi.stubGlobal('fetch', fetchMock);
  const result = fetchDailyOfficialChileanRates(true);
  await vi.advanceTimersByTimeAsync(12_000);
  expect(await result).toEqual(cache);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
