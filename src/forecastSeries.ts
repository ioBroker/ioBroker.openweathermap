import type { Forecast } from '@iobroker/adapter-core';

const HOUR = 3_600_000;

/** Step of the API */
const STEP = 3 * HOUR;

/** After this time without a new answer nothing should be switched by the forecast anymore */
const MAX_AGE = 12 * HOUR;

/** The part of one entry of the answer that is used here */
export interface ForecastEntry {
    /** UTC in seconds */
    dt: number;
    main?: { temp?: number };
    clouds?: { all?: number };
    wind?: { speed?: number };
    rain?: { '3h'?: number };
    snow?: { '3h'?: number };
}

export type ForecastSeriesName = 'temperature' | 'precipitation' | 'windSpeed' | 'clouds';

function precipitationPerHour(entry: ForecastEntry): number {
    // missing rain or snow means "no precipitation" and not "unknown"
    return Math.round((((entry.rain?.['3h'] || 0) + (entry.snow?.['3h'] || 0)) / 3) * 1000) / 1000;
}

/** Value at a moment: every time gets the value of the nearest entry */
function momentsToPoints(
    list: ForecastEntry[],
    getValue: (entry: ForecastEntry) => number | undefined,
): Forecast.ForecastPoint[] {
    const points: Forecast.ForecastPoint[] = [];
    list.forEach((entry, i) => {
        const value = getValue(entry);
        if (typeof value !== 'number') {
            return;
        }
        const time = entry.dt * 1000;
        if (!i) {
            // The first entry is up to 3 hours ahead. Without this interval there would be no value for now
            points.push({ start: time - STEP, end: time - STEP / 2, value });
        }
        points.push({ start: time - STEP / 2, end: time + STEP / 2, value });
    });
    return points;
}

/** Amount of the 3 hours before the time of the entry */
function amountsToPoints(list: ForecastEntry[], getValue: (entry: ForecastEntry) => number): Forecast.ForecastPoint[] {
    return list.map(entry => ({ start: entry.dt * 1000 - STEP, end: entry.dt * 1000, value: getValue(entry) }));
}

/**
 * Converts the answer of the API into the common format for forecasts of ioBroker.
 *
 * `dt` has two meanings in the answer: temperature, wind and clouds are the values at this moment, but rain and snow
 * are the amount of the 3 hours before it. The amount is converted to mm/h, so that it does not depend on the length
 * of the interval. The API has only mm, also for imperial units.
 *
 * @param list The entries of the answer
 * @param imperial If the values were requested in imperial units
 * @param now Time of the answer. The API does not tell when the forecast was made
 */
export function getForecastSeries(
    list: ForecastEntry[],
    imperial: boolean,
    now: number,
): Record<ForecastSeriesName, Forecast.Forecast> {
    const create = (unit: string, points: Forecast.ForecastPoint[]): Forecast.Forecast => ({
        issuedAt: now,
        expiresAt: now + MAX_AGE,
        unit,
        points,
    });

    return {
        temperature: create(
            imperial ? '°F' : '°C',
            momentsToPoints(list, entry => entry.main?.temp),
        ),
        precipitation: create('mm/h', amountsToPoints(list, precipitationPerHour)),
        windSpeed: create(
            imperial ? 'mph' : 'm/s',
            momentsToPoints(list, entry => entry.wind?.speed),
        ),
        clouds: create(
            '%',
            momentsToPoints(list, entry => entry.clouds?.all),
        ),
    };
}
