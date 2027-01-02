import { readFileSync } from 'node:fs';
import axios, { type AxiosRequestConfig } from 'axios';
import { Adapter, Forecast, type AdapterOptions } from '@iobroker/adapter-core';
import { getForecastSeries, type ForecastSeriesName } from './forecastSeries';
import type { OpenWeatherMapAdapterConfig } from './types';

interface Task {
    id: string;
    val?: ioBroker.StateValue;
    obj?: ioBroker.StateObject;
    day?: number;
    period?: number;
}

interface OpenWeatherMapCurrent {
    coord: {
        lon: number;
        lat: number;
    };
    weather: Array<{
        id: number;
        main: string;
        description: string;
        icon: string;
    }>;
    base: string;
    main: {
        temp: number;
        feels_like: number;
        temp_min: number;
        temp_max: number;
        pressure: number;
        humidity: number;
        sea_level: number;
        grnd_level: number;
    };
    visibility: number;
    wind: {
        speed: number;
        deg: number;
        gust: number;
        dir: string;
    };
    clouds: {
        all: number;
    };
    dt: number;
    sys: {
        type: number;
        id: number;
        country: string;
        sunrise: number;
        sunset: number;
    };
    timezone: number;
    id: number;
    name: string;
    cod: number;
}

interface OpenWeatherMapForecastDay {
    dt: number;
    main: {
        temp: number;
        feels_like: number;
        temp_min: number;
        temp_max: number;
        pressure: number;
        sea_level: number;
        grnd_level: number;
        humidity: number;
        temp_kf: number;
    };
    weather: Array<{
        id: number;
        main: string;
        description: string;
        icon: string;
    }>;
    clouds: {
        all: number;
    };
    wind: {
        speed: number;
        deg: number;
        gust: number;
        dir: string;
    };
    visibility: number;
    pop: number;
    rain?: {
        '3h': number;
    };
    sys: {
        pod: string;
    };
    dt_txt: string;
}

interface OpenWeatherMapForecast {
    cod: string;
    message: number;
    cnt: number;
    list: OpenWeatherMapForecastDay[];
    city: {
        id: number;
        name: string;
        coord: {
            lat: number;
            lon: number;
        };
        country: string;
        population: number;
        timezone: number;
        sunrise: number;
        sunset: number;
    };
}

interface ForecastWeatherResult {
    clouds: number;
    date: number;
    day: string;
    day_short: string;
    humidity: number;
    icon: string;
    precipitationRain: number | null;
    precipitationSnow: number | null;
    pressure: number;
    state: string;
    temperatureFeel: number;
    temperatureMax: number;
    temperatureMin: number;
    title: string;
    visibility: number;
    windDirection: number;
    windDirectionText: string;
    windSpeed: number;
    precipitation: number | null;
    precipitationChance?: number | null;
}

interface CurrentWeatherResult extends ForecastWeatherResult {
    sunrise: number;
    sunset: number;
    temperature: number;
    windGust: number;
}

/**
 * API keys consist only of letters and digits. An encrypted value never does: it starts with `$/aes-192-cbc:`, or,
 * on a system with an old secret, it is XOR-encoded and contains control characters.
 */
function isPlainApiKey(value: string): boolean {
    return /^[0-9a-zA-Z]+$/.test(value);
}

/** Names of the folders with the forecast, `%s` is the number of the day or of the period */
const FOLDER_NAMES: Record<'day' | 'period', Record<ioBroker.Languages, string>> = {
    day: {
        en: 'Forecast for day %s',
        de: 'Vorhersage für Tag %s',
        ru: 'Прогноз на день %s',
        pt: 'Previsão para o dia %s',
        nl: 'Voorspelling voor dag %s',
        fr: 'Prévisions pour le jour %s',
        it: 'Previsione per il giorno %s',
        es: 'Previsión para el día %s',
        pl: 'Prognoza na dzień %s',
        uk: 'Прогноз на день %s',
        'zh-cn': '第 %s 天的预报',
    },
    period: {
        en: 'Forecast for period %s (3 hours)',
        de: 'Vorhersage für Zeitraum %s (3 Stunden)',
        ru: 'Прогноз на период %s (3 часа)',
        pt: 'Previsão para o período %s (3 horas)',
        nl: 'Voorspelling voor periode %s (3 uur)',
        fr: 'Prévisions pour la période %s (3 heures)',
        it: 'Previsione per il periodo %s (3 ore)',
        es: 'Previsión para el período %s (3 horas)',
        pl: 'Prognoza na okres %s (3 godziny)',
        uk: 'Прогноз на період %s (3 години)',
        'zh-cn': '时段 %s 的预报（3 小时）',
    },
};

/** Name of the folder with the forecasts in the common format */
const SERIES_FOLDER_NAME: Record<ioBroker.Languages, string> = {
    en: 'Forecasts as JSON',
    de: 'Vorhersagen als JSON',
    ru: 'Прогнозы в формате JSON',
    pt: 'Previsões como JSON',
    nl: 'Voorspellingen als JSON',
    fr: 'Prévisions au format JSON',
    it: 'Previsioni in formato JSON',
    es: 'Previsiones como JSON',
    pl: 'Prognozy w formacie JSON',
    uk: 'Прогнози у форматі JSON',
    'zh-cn': 'JSON 格式的预报',
};

/** Names of the states with the forecasts in the common format */
const SERIES_NAMES: Record<ForecastSeriesName, Record<ioBroker.Languages, string>> = {
    temperature: {
        en: 'Temperature forecast',
        de: 'Temperaturvorhersage',
        ru: 'Прогноз температуры',
        pt: 'Previsão da temperatura',
        nl: 'Temperatuurvoorspelling',
        fr: 'Prévision de la température',
        it: 'Previsione della temperatura',
        es: 'Previsión de la temperatura',
        pl: 'Prognoza temperatury',
        uk: 'Прогноз температури',
        'zh-cn': '温度预报',
    },
    precipitation: {
        en: 'Precipitation forecast',
        de: 'Niederschlagsvorhersage',
        ru: 'Прогноз осадков',
        pt: 'Previsão da precipitação',
        nl: 'Neerslagvoorspelling',
        fr: 'Prévision des précipitations',
        it: 'Previsione delle precipitazioni',
        es: 'Previsión de las precipitaciones',
        pl: 'Prognoza opadów',
        uk: 'Прогноз опадів',
        'zh-cn': '降水预报',
    },
    windSpeed: {
        en: 'Wind speed forecast',
        de: 'Vorhersage der Windgeschwindigkeit',
        ru: 'Прогноз скорости ветра',
        pt: 'Previsão da velocidade do vento',
        nl: 'Voorspelling van de windsnelheid',
        fr: 'Prévision de la vitesse du vent',
        it: 'Previsione della velocità del vento',
        es: 'Previsión de la velocidad del viento',
        pl: 'Prognoza prędkości wiatru',
        uk: 'Прогноз швидкості вітру',
        'zh-cn': '风速预报',
    },
    clouds: {
        en: 'Cloudiness forecast',
        de: 'Bewölkungsvorhersage',
        ru: 'Прогноз облачности',
        pt: 'Previsão da nebulosidade',
        nl: 'Bewolkingsvoorspelling',
        fr: 'Prévision de la nébulosité',
        it: 'Previsione della nuvolosità',
        es: 'Previsión de la nubosidad',
        pl: 'Prognoza zachmurzenia',
        uk: 'Прогноз хмарності',
        'zh-cn': '云量预报',
    },
};

class Openweathermap extends Adapter {
    declare config: OpenWeatherMapAdapterConfig;
    currentIds: ioBroker.StateObject[] = [];
    forecastIds: ioBroker.StateObject[] = [];
    tasks: Task[] = [];
    unloaded: boolean = false;
    lastWindAngle: ioBroker.StateValue | undefined;

    public constructor(options: Partial<AdapterOptions> = {}) {
        super({
            ...options,
            name: 'openweathermap',
            ready: () => this.onReady(),
            unload: (callback: () => void) => this.onUnload(callback),
        });
    }

    /**
     * Create the object above the states of a forecast day or period, if it does not exist yet.
     *
     * It is a folder and not a channel on purpose: the states of a period have the roles of day 0, so the type
     * detector would find a weather forecast of its own in each of the 40 periods if they were channels.
     *
     * @param type `day` (summary of a day) or `period` (step of 3 hours)
     * @param index number of the day or period, starting with 0
     */
    async createForecastFolder(type: 'day' | 'period', index: number): Promise<void> {
        const name: Record<ioBroker.Languages, string> = { ...FOLDER_NAMES[type] };
        for (const lang of Object.keys(name) as ioBroker.Languages[]) {
            name[lang] = name[lang].replace('%s', index.toString());
        }
        await this.setObjectNotExistsAsync(`forecast.${type}${index}`, {
            type: 'folder',
            common: { name },
            native: {},
        });
    }

    sleep(ms: number): Promise<void> {
        return new Promise(resolve => this.setTimeout(() => !this.unloaded && resolve(), ms));
    }

    async onReady(): Promise<void> {
        try {
            const instObj = await this.getForeignObjectAsync(`system.adapter.${this.namespace}`);
            let changed = false;
            if (
                instObj?.common?.schedule &&
                (instObj.common.schedule === '11 * * * *' || instObj.common.schedule === '*/15 * * * *')
            ) {
                instObj.common.schedule = `${Math.floor(Math.random() * 60)} * * * *`;
                this.log.info(`Default schedule found and adjusted to spread calls better over the full hour!`);
                changed = true;
            }

            // Versions before `encryptedNative` stored the key as plain text. The controller "decrypted" this
            // to garbage in `this.config`, so only the object tells what is really stored.
            const storedKey: unknown = instObj?.native?.apikey;
            if (instObj && typeof storedKey === 'string' && isPlainApiKey(storedKey.trim())) {
                // this run works with the right key, even if storing it fails
                this.config.apikey = storedKey.trim();
                instObj.native.apikey = this.encrypt(this.config.apikey);
                this.log.info('API key was stored as plain text and is encrypted now');
                changed = true;
            }

            if (instObj && changed) {
                await this.setForeignObjectAsync(`system.adapter.${this.namespace}`, instObj);
                this.terminate();
                return;
            }
        } catch (err) {
            this.log.error(`Could not check or adjust the instance settings: ${(err as Error).message}`);
        }

        const delay = Math.floor(Math.random() * 30000);
        this.log.debug(`Delay execution by ${delay}ms to better spread API calls`);
        await this.sleep(delay);

        this.config.language ||= 'en';
        this.config.location = (this.config.location || '').trim();

        const queryParams: {
            lat?: string;
            lon?: string;
            q?: string;
            id?: number;
            lang?: string;
            appid?: string;
            units?: 'imperial' | 'metric';
        } = {};
        if (parseInt(this.config.location, 10).toString() === this.config.location) {
            // City ID. List of city ID 'city.list.json.gz' can be downloaded here: http://bulk.openweathermap.org/sample/

            this.log.debug(`Request by "ID": ${this.config.location}`);
            queryParams.id = +this.config.location;
        } else if (this.config.location && this.config.location[0] >= '0' && this.config.location[0] <= '9') {
            // Geographical coordinates (latitude, longitude)

            const parts = this.config.location.split(',');
            this.log.debug(`Request by "lon/lat" - lat: ${parts[0]} / lon: ${parts[1]}`);

            queryParams.lat = parts[0];
            queryParams.lon = parts[1];
        } else {
            // City name, state code and country code divided by comma, Please, refer to ISO 3166 for the state codes or country codes.

            this.log.debug(`Request by "q": ${this.config.location}`);

            queryParams.q = this.config.location;
        }

        queryParams.lang = this.config.language;
        queryParams.appid = this.config.apikey;
        queryParams.units = this.config.imperial ? 'imperial' : 'metric';

        this.getStatesOf('forecast', '', async (err: Error | null | undefined, states?: ioBroker.StateObject[]) => {
            if (err || !states) {
                return;
            }
            for (let s = 0; s < states.length; s++) {
                if (states[s] && states[s].native && states[s].native.type === 'current') {
                    this.currentIds.push(states[s]);
                } else if (states[s] && states[s].native && states[s].native.type === 'forecast') {
                    const m = states[s]._id.match(/\.day(\d+)\./);
                    if (m && m[1] !== '0') {
                        continue;
                    }
                    this.forecastIds.push(states[s]);
                }
            }

            await this.checkUnits();

            if (this.config.location.startsWith('file:')) {
                const json = JSON.parse(readFileSync(this.config.location.substring('file:'.length), 'utf-8'));
                await this.parseForecast(json);
                this.end();
            } else {
                void this.requestCurrent(queryParams)
                    .then(() => this.requestForecast(queryParams))
                    .catch(e => this.log.error(e))
                    .then(() => {
                        this.end();
                    });
            }
        });
    }

    async processTasks(): Promise<void> {
        if (!this.unloaded) {
            if (this.tasks.length) {
                for (const task of this.tasks) {
                    if (this.unloaded) {
                        break;
                    }
                    let tempId: string | string[] = task.id.split('.');
                    tempId = tempId[tempId.length - 1];
                    if (task.val !== undefined) {
                        if (tempId === 'windDirection') {
                            this.lastWindAngle = task.val;
                            this.log.debug(`Wind direction value: ${this.lastWindAngle}, task.id: ${task.id}`);
                        }
                        if (task.obj) {
                            const expectedRole =
                                typeof task.day === 'number'
                                    ? task.obj.common.role.replace(/\.\d+$/, `.${task.day}`)
                                    : task.obj.common.role;
                            let obj = (await this.getObjectAsync(task.id)) as ioBroker.StateObject | null;
                            if (!obj) {
                                this.log.debug(`Object ${task.id} not found, creating it`);
                                obj = JSON.parse(JSON.stringify(task.obj));
                                obj!._id = task.id;
                                obj!.common.role = expectedRole;
                                await this.setObjectAsync(task.id, obj!);
                                if (tempId === 'windDirectionText') {
                                    await this.setStateAsync(
                                        task.id,
                                        this.angleToDirectionString(this.lastWindAngle),
                                        true,
                                    );
                                    this.log.debug(
                                        `Wind direction value: ${this.angleToDirectionString(this.lastWindAngle)}, task.id: ${task.id}`,
                                    );
                                } else {
                                    await this.setStateAsync(task.id, task.val, true);
                                }
                            } else {
                                if (obj.common.role !== expectedRole) {
                                    await this.extendObjectAsync(task.id, { common: { role: expectedRole } });
                                }
                                if (tempId === 'windDirectionText') {
                                    await this.setStateAsync(
                                        task.id,
                                        this.angleToDirectionString(this.lastWindAngle),
                                        true,
                                    );
                                    this.log.debug(
                                        `Wind direction value: ${this.angleToDirectionString(this.lastWindAngle)}, task.id: ${task.id}`,
                                    );
                                } else {
                                    await this.setStateAsync(task.id, task.val, true);
                                }
                            }
                        } else {
                            if (tempId === 'windDirectionText') {
                                await this.setStateAsync(
                                    task.id,
                                    this.angleToDirectionString(this.lastWindAngle),
                                    true,
                                );
                                this.log.debug(
                                    `Wind direction value: ${this.angleToDirectionString(this.lastWindAngle)}, task.id: ${task.id}`,
                                );
                            } else {
                                await this.setStateAsync(task.id, task.val, true);
                            }
                        }
                    } else if (task.obj !== undefined) {
                        await this.setObjectAsync(task.id, task.obj);
                    } else {
                        this.log.error(`Unknown task: ${JSON.stringify(task)}`);
                    }
                }
            }
        }
        this.tasks = [];
    }

    extractValue(data: Record<string, any>, path: string | string[], i: number = 0): any {
        if (typeof path === 'string') {
            path = path.split('.');
        }
        i ||= 0;
        if (Object.prototype.hasOwnProperty.call(data, path[i])) {
            data = data[path[i]];
            if (i === path.length - 1) {
                return data;
            }
            if (typeof data === 'object') {
                return this.extractValue(data, path, i + 1);
            }
            return null;
        }
        return null;
    }

    extractValues<T>(data: OpenWeatherMapCurrent | OpenWeatherMapForecastDay, ids: ioBroker.StateObject[]): T {
        const result: Record<string, any> = {};
        for (let i = 0; i < ids.length; i++) {
            if (ids[i].native.path) {
                result[ids[i]._id.split('.').pop() as string] = this.extractValue(data, ids[i].native.path);
            }
        }
        // Missing rain/snow means "no precipitation" and not "unknown"
        if (result.precipitationRain === null) {
            result.precipitationRain = 0;
        }
        if (result.precipitationSnow === null) {
            result.precipitationSnow = 0;
        }
        result.precipitation = (result.precipitationRain || 0) + (result.precipitationSnow || 0);

        // the API delivers 0..1
        if (typeof result.precipitationChance === 'number') {
            result.precipitationChance = Math.round(result.precipitationChance * 100);
        }

        result.icon = result.icon ? `https://openweathermap.org/img/w/${result.icon}.png` : null;

        if (result.sunrise) {
            result.sunrise *= 1000;
        }
        if (result.sunset) {
            result.sunset *= 1000;
        }
        if (result.date) {
            result.date = result.date * 1000;
            result.day = new Date(result.date).toLocaleDateString(this.config.language, { weekday: 'long' });
            result.day_short = new Date(result.date).toLocaleDateString(this.config.language, { weekday: 'short' });
        }
        return result as T;
    }

    async parseCurrent(data: OpenWeatherMapCurrent): Promise<void> {
        const result = this.extractValues<CurrentWeatherResult>(data, this.currentIds);
        for (const attr in result) {
            if (!Object.prototype.hasOwnProperty.call(result, attr)) {
                continue;
            }
            this.tasks.push({ id: `forecast.current.${attr}`, val: (result as Record<string, any>)[attr] });
        }
        await this.processTasks();
    }

    async calculateAverage(sum: ForecastWeatherResult[], day: number): Promise<void> {
        const counts: Record<string, number> = {};
        const result: {
            clouds?: number;
            date?: number;
            day?: string;
            day_short?: string;
            humidity?: number;
            icon?: string;
            precipitationRain?: number | null;
            precipitationSnow?: number | null;
            pressure?: number;
            state?: string;
            temperatureFeel?: number;
            temperatureMax?: number;
            temperatureMin?: number;
            title?: string;
            visibility?: number;
            windDirection?: number;
            windDirectionText?: string;
            windSpeed?: number;
            precipitation?: number | null;
            precipitationChance?: number;
        } = {};
        for (let i = 0; i < sum.length; i++) {
            if (new Date(sum[i].date).getHours() >= 12) {
                result.icon ||= sum[i].icon;
                result.state ||= sum[i].state;
                result.title ||= sum[i].title;
                result.date ||= sum[i].date;
                result.day ||= new Date(sum[i].date).toLocaleDateString(this.config.language, { weekday: 'long' });
                result.day_short ||= new Date(sum[i].date).toLocaleDateString(this.config.language, {
                    weekday: 'short',
                });
                result.windDirectionText ||= sum[i].windDirectionText;
            }

            if (result.temperatureFeel === undefined || result.temperatureFeel > sum[i].temperatureFeel) {
                result.temperatureFeel = sum[i].temperatureFeel;
            }
            if (result.temperatureMin === undefined || result.temperatureMin > sum[i].temperatureMin) {
                result.temperatureMin = sum[i].temperatureMin;
            }
            if (result.temperatureMax === undefined || result.temperatureMax < sum[i].temperatureMax) {
                result.temperatureMax = sum[i].temperatureMax;
            }
            result.clouds ||= 0;
            counts.clouds ||= 0;
            if (sum[i].clouds !== null) {
                result.clouds += sum[i].clouds;
                counts.clouds++;
            }

            result.humidity ||= 0;
            counts.humidity ||= 0;
            if (sum[i].humidity !== null) {
                result.humidity += sum[i].humidity;
                counts.humidity++;
            }

            result.pressure ||= 0;
            counts.pressure ||= 0;
            if (sum[i].pressure !== null) {
                result.pressure += sum[i].pressure;
                counts.pressure++;
            }

            result.visibility ||= 0;
            counts.visibility ||= 0;
            if (sum[i].visibility !== null) {
                result.visibility += sum[i].visibility;
                counts.visibility++;
            }

            result.precipitationRain ||= 0;
            counts.precipitationRain ||= 0;
            if (sum[i].precipitationRain !== null) {
                result.precipitationRain += sum[i].precipitationRain!;
                counts.precipitationRain++;
            }

            result.precipitationSnow ||= 0;
            counts.precipitationSnow ||= 0;
            if (sum[i].precipitationSnow !== null) {
                result.precipitationSnow += sum[i].precipitationSnow!;
                counts.precipitationSnow++;
            }

            result.windDirection ||= 0;
            counts.windDirection ||= 0;
            if (sum[i].windDirection !== null) {
                result.windDirection += sum[i].windDirection;
                counts.windDirection++;
            }

            const chance = sum[i].precipitationChance;
            if (typeof chance === 'number' && (result.precipitationChance ?? -1) < chance) {
                result.precipitationChance = chance;
            }

            if (result.windSpeed === undefined || result.windSpeed < sum[i].windSpeed) {
                result.windSpeed = sum[i].windSpeed;
            }
        }
        for (const attr in counts) {
            if (!Object.prototype.hasOwnProperty.call(counts, attr)) {
                continue;
            }
            if (counts[attr]) {
                // rain and snow must stay a sum over the day and may not be averaged
                if (attr === 'precipitationRain' || attr === 'precipitationSnow') {
                    continue;
                }
                (result as Record<string, number>)[attr] = Math.round(
                    (result as Record<string, number>)[attr] / counts[attr],
                );
            } else {
                (result as Record<string, any>)[attr] = null;
            }
        }

        result.icon ||= sum[sum.length - 1].icon;
        result.state ||= sum[sum.length - 1].state;
        result.title ||= sum[sum.length - 1].title;
        result.date ||= sum[sum.length - 1].date;
        result.day ||= new Date(sum[sum.length - 1].date).toLocaleDateString(this.config.language, {
            weekday: 'long',
        });
        result.day_short ||= new Date(sum[sum.length - 1].date).toLocaleDateString(this.config.language, {
            weekday: 'short',
        });

        if (result.precipitationRain === null && result.precipitationSnow === null) {
            result.precipitation = 0;
        } else {
            result.precipitation = (result.precipitationRain || 0) + (result.precipitationSnow || 0);
        }

        this.log.debug(`Process forecast for day ${day}`);
        await this.createForecastFolder('day', day);
        for (const attr in result) {
            if (!Object.prototype.hasOwnProperty.call(result, attr)) {
                continue;
            }
            this.tasks.push({
                id: `forecast.day${day}.${attr}`,
                val: (result as Record<string, any>)[attr],
                obj: this.forecastIds.find(obj => obj._id.split('.').pop() === attr),
                day,
            });
        }
        await this.processTasks();
    }

    async parseForecast(data: OpenWeatherMapForecast): Promise<void> {
        let sum: ForecastWeatherResult[] = [];
        let date: number | null = null;
        let day = 0;

        for (let period = 0; period < data.list.length; period++) {
            const values = this.extractValues<ForecastWeatherResult>(data.list[period], this.forecastIds);
            const curDate = new Date(values.date).getDate();
            if (date === null) {
                sum.push(values);
                date = curDate;
            } else if (date !== curDate) {
                date = curDate;
                await this.calculateAverage(sum, day);
                day++;
                sum = [values];
            } else {
                sum.push(values);
            }

            await this.createForecastFolder('period', period);
            Object.keys(values).forEach(attr =>
                this.tasks.push({
                    id: `forecast.period${period}.${attr}`,
                    val: (values as Record<string, any>)[attr],
                    obj: this.forecastIds.find(obj => obj._id.split('.').pop() === attr),
                    period,
                }),
            );
        }
        if (sum.length) {
            await this.calculateAverage(sum, day);
        }
        await this.processTasks();
        await this.storeForecastSeries(data.list);
    }

    /**
     * Store the forecast a second time in the common format (role `json.forecast`), which scripts and charts can read
     * without knowing this adapter.
     *
     * @param list entries of the answer
     */
    async storeForecastSeries(list: OpenWeatherMapForecastDay[]): Promise<void> {
        if (this.unloaded) {
            return;
        }
        try {
            // a folder and not a channel for the same reason as in `createForecastFolder`
            await this.setObjectNotExistsAsync('forecast.series', {
                type: 'folder',
                common: { name: SERIES_FOLDER_NAME },
                native: {},
            });
            const series = getForecastSeries(list, this.config.imperial, Date.now());
            for (const name of Object.keys(series) as ForecastSeriesName[]) {
                await Forecast.setForecast(this, `forecast.series.${name}`, series[name], {
                    name: SERIES_NAMES[name],
                });
            }
        } catch (e) {
            this.log.warn(`Cannot store the forecast series: ${(e as Error).message}`);
        }
    }

    requestCurrent(queryParams: {
        lat?: string;
        lon?: string;
        q?: string;
        id?: number;
        lang?: string;
        appid?: string;
        units?: 'imperial' | 'metric';
    }): Promise<void> {
        return new Promise((resolve, reject) => {
            axios({
                method: 'get',
                baseURL: 'https://api.openweathermap.org/data/2.5/weather',
                params: queryParams,
                timeout: 10000,
                responseType: 'json',
                validateStatus: status => status === 200,
            } as AxiosRequestConfig)
                .then(async response => {
                    // this.log.debug(`Received current response: ${JSON.stringify(response.data)}`);
                    await this.parseCurrent(response.data);
                    resolve();
                })
                .catch(error => {
                    if (error.response) {
                        reject(new Error(`Error: ${error.response.status}`));
                    } else if (error.request) {
                        reject(new Error(`Error: no data received for Current Weather data`));
                    } else {
                        reject(new Error(`Error: ${error.message}`));
                    }
                    console.log(error.config);
                });
        });
    }

    requestForecast(queryParams: Record<string, any>): Promise<void> {
        return new Promise((resolve, reject) => {
            axios({
                method: 'get',
                baseURL: 'https://api.openweathermap.org/data/2.5/forecast',
                params: queryParams,
                timeout: 10000,
                responseType: 'json',
                validateStatus: status => status === 200,
            } as AxiosRequestConfig)
                .then(async response => {
                    // this.log.debug(`Received forecast response: ${JSON.stringify(response.data)}`);
                    await this.parseForecast(response.data);
                    resolve();
                })
                .catch(error => {
                    if (error.response) {
                        reject(new Error(`Error: ${error.response.status}`));
                    } else if (error.request) {
                        reject(new Error(`Error: no data received for Forecast`));
                    } else {
                        reject(new Error(`Error: ${error.message}`));
                    }
                    console.log(error.config);
                });
        });
    }

    async checkUnits(): Promise<void> {
        for (let i = 0; i < this.currentIds.length; i++) {
            if (!this.currentIds[i].native.imperial) {
                continue;
            }
            if (this.config.imperial) {
                if (this.currentIds[i].common.unit !== this.currentIds[i].native.imperial) {
                    this.currentIds[i].common.unit = this.currentIds[i].native.imperial;
                    this.tasks.push({ id: this.currentIds[i]._id, obj: this.currentIds[i] });
                }
            } else {
                if (this.currentIds[i].common.unit !== this.currentIds[i].native.metric) {
                    this.currentIds[i].common.unit = this.currentIds[i].native.metric;
                    this.tasks.push({ id: this.currentIds[i]._id, obj: this.currentIds[i] });
                }
            }
        }
        await this.processTasks();
    }

    angleToDirectionString(grade: any): string {
        grade = parseFloat(grade);
        if (isNaN(grade) || grade < 0.0 || grade > 360.0) {
            return '--';
        }
        // 16 compass points, clockwise starting at north
        let directions = [
            'N',
            'NNE',
            'NE',
            'ENE',
            'E',
            'ESE',
            'SE',
            'SSE',
            'S',
            'SSW',
            'SW',
            'WSW',
            'W',
            'WNW',
            'NW',
            'NNW',
        ];
        if (this.config.language === 'de') {
            directions = [
                'N',
                'NNO',
                'NO',
                'ONO',
                'O',
                'OSO',
                'SO',
                'SSO',
                'S',
                'SSW',
                'SW',
                'WSW',
                'W',
                'WNW',
                'NW',
                'NNW',
            ];
        }
        if (this.config.language === 'ru') {
            directions = [
                'С',
                'ССВ',
                'СВ',
                'ВСВ',
                'В',
                'ВЮВ',
                'ЮВ',
                'ЮЮВ',
                'Ю',
                'ЮЮЗ',
                'ЮЗ',
                'ЗЮЗ',
                'З',
                'ЗСЗ',
                'СЗ',
                'ССЗ',
            ];
        }
        if (this.config.language === 'pt') {
            directions = [
                'N',
                'NNE',
                'NE',
                'ENE',
                'E',
                'ESE',
                'SE',
                'SSE',
                'S',
                'SSO',
                'SO',
                'OSO',
                'O',
                'ONO',
                'NO',
                'NNO',
            ];
        }
        if (this.config.language === 'nl') {
            directions = [
                'N',
                'NNO',
                'NO',
                'ONO',
                'O',
                'OSO',
                'ZO',
                'ZZO',
                'Z',
                'ZZW',
                'ZW',
                'WZW',
                'W',
                'WNW',
                'NW',
                'NNW',
            ];
        }
        if (this.config.language === 'fr') {
            directions = [
                'N',
                'NNE',
                'NE',
                'ENE',
                'E',
                'ESE',
                'SE',
                'SSE',
                'S',
                'SSO',
                'SO',
                'OSO',
                'O',
                'ONO',
                'NO',
                'NNO',
            ];
        }
        if (this.config.language === 'it') {
            directions = [
                'N',
                'NNE',
                'NE',
                'ENE',
                'E',
                'ESE',
                'SE',
                'SSE',
                'S',
                'SSO',
                'SO',
                'OSO',
                'O',
                'ONO',
                'NO',
                'NNO',
            ];
        }
        if (this.config.language === 'es') {
            directions = [
                'N',
                'NNE',
                'NE',
                'ENE',
                'E',
                'ESE',
                'SE',
                'SSE',
                'S',
                'SSO',
                'SO',
                'OSO',
                'O',
                'ONO',
                'NO',
                'NNO',
            ];
        }
        if (this.config.language === 'pl') {
            directions = [
                'N',
                'NNE',
                'NE',
                'ENE',
                'E',
                'ESE',
                'SE',
                'SSE',
                'S',
                'SSW',
                'SW',
                'WSW',
                'W',
                'WNW',
                'NW',
                'NNW',
            ];
        }
        if (this.config.language === 'uk') {
            directions = [
                'Пн',
                'ПнПнСх',
                'ПнСх',
                'СхПнСх',
                'Сх',
                'СхПдСх',
                'ПдСх',
                'ПдПдСх',
                'Пд',
                'ПдПдЗх',
                'ПдЗх',
                'ЗхПдЗх',
                'Зх',
                'ЗхПнЗх',
                'ПнЗх',
                'ПнПнЗх',
            ];
        }
        if (this.config.language === 'zh-cn') {
            directions = [
                '北',
                '东北偏北',
                '东北',
                '东北偏东',
                '东',
                '东南偏东',
                '东南',
                '东南偏南',
                '南',
                '西南偏南',
                '西南',
                '西南偏西',
                '西',
                '西北偏西',
                '西北',
                '西北偏北',
            ];
        }

        const index = Math.round((grade % 360) / 22.5) % 16;
        return directions[index];
    }

    end(): void {
        if (this.unloaded) {
            return;
        }

        if (this.stop) {
            this.stop?.().catch(error => this.log.error(error));
        }
    }

    onUnload(callback: () => void): void {
        this.unloaded = true;
        try {
            this.log.debug('cleaned everything up...');
            callback();
        } catch {
            callback();
        }
    }
}

if (require.main !== module) {
    // Export the constructor in compact mode
    module.exports = (options: Partial<AdapterOptions> | undefined) => new Openweathermap(options);
} else {
    // otherwise start the instance directly
    (() => new Openweathermap())();
}
