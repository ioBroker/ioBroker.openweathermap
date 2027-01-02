const path = require('node:path');
const assert = require('node:assert/strict');
const { tests } = require('@iobroker/testing');

// Run unit tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.unit(path.join(__dirname, '..'));

describe('objects of the forecast', () => {
    const NAMESPACE = 'openweathermap.0';
    const adapterCore = require.resolve('@iobroker/adapter-core');
    const main = require.resolve('../build/main.js');
    let original;

    /** The adapter on top of an object database in memory, with the objects of io-package.json */
    function createAdapter() {
        const objects = {};
        for (const obj of JSON.parse(JSON.stringify(require('../io-package.json').instanceObjects))) {
            objects[`${NAMESPACE}.${obj._id}`] = { ...obj, _id: `${NAMESPACE}.${obj._id}` };
        }
        const adapter = require(main)();
        adapter.config = { language: 'en' };
        adapter.forecastIds = Object.values(objects).filter(obj => obj.native.type === 'forecast');
        return { adapter, objects };
    }

    before(() => {
        // the real module looks for an installed js-controller and its base class connects to the databases
        original = require.cache[adapterCore];
        class Adapter {
            log = { debug: () => {}, info: () => {}, warn: () => {}, error: message => assert.fail(message) };
        }
        // this part of the module works without js-controller
        const Forecast = require('@iobroker/adapter-core/forecast');
        require.cache[adapterCore] = {
            id: adapterCore,
            filename: adapterCore,
            loaded: true,
            exports: { Adapter, Forecast },
        };
        delete require.cache[main];
    });

    after(() => {
        if (original) {
            require.cache[adapterCore] = original;
        } else {
            delete require.cache[adapterCore];
        }
        delete require.cache[main];
    });

    function connect(adapter, objects) {
        const states = {};
        adapter.getObjectAsync = async id => objects[`${NAMESPACE}.${id}`] || null;
        adapter.setObjectAsync = async (id, obj) => {
            objects[`${NAMESPACE}.${id}`] = obj;
        };
        adapter.setObjectNotExistsAsync = async (id, obj) => {
            objects[`${NAMESPACE}.${id}`] ||= obj;
        };
        adapter.extendObjectAsync = async () => {};
        adapter.namespace = NAMESPACE;
        adapter.getStateAsync = async id => (id in states ? { val: states[id] } : null);
        adapter.setStateAsync = async (id, val) => {
            states[id] = val;
        };
        return states;
    }

    it('have an object above every state', async () => {
        const { adapter, objects } = createAdapter();
        const states = connect(adapter, objects);
        const day0 = objects[`${NAMESPACE}.forecast.day0`];
        await adapter.parseForecast(JSON.parse(JSON.stringify(require('./lib/forecast.json'))));

        const missing = Object.keys(states)
            .map(id => `${NAMESPACE}.${id.substring(0, id.lastIndexOf('.'))}`)
            .filter(id => !objects[id]);
        assert.deepEqual([...new Set(missing)], []);
        assert.ok(states['forecast.day1.temperatureMin'] !== undefined);
        assert.ok(states['forecast.period39.temperatureMin'] !== undefined);

        // folders: as channels, the type detector would find 40 more weather forecasts
        assert.equal(objects[`${NAMESPACE}.forecast.day1`].type, 'folder');
        assert.equal(objects[`${NAMESPACE}.forecast.period0`].type, 'folder');
        assert.equal(objects[`${NAMESPACE}.forecast.period39`].common.name.en, 'Forecast for period 39 (3 hours)');
        // the channel of io-package.json stays as it is
        assert.equal(objects[`${NAMESPACE}.forecast.day0`], day0);
    });

    it('store the probability of precipitation in %, and the highest one for the day', async () => {
        const { adapter, objects } = createAdapter();
        const states = connect(adapter, objects);
        const answer = JSON.parse(JSON.stringify(require('./lib/forecast.json')));
        // three periods of the same day, whatever the time zone is
        const noon = new Date(2027, 0, 2, 12).getTime() / 1000;
        answer.list = [{ pop: 0.2 }, { pop: 0.567 }, {}].map((pop, i) => ({ ...answer.list[0], dt: noon + i * 10800, ...pop }));
        answer.list.push({ ...answer.list[0], dt: noon + 86400, pop: 0 });
        await adapter.parseForecast(answer);

        assert.equal(states['forecast.period0.precipitationChance'], 20);
        assert.equal(states['forecast.period1.precipitationChance'], 57);
        assert.equal(states['forecast.period2.precipitationChance'], null);
        assert.equal(states['forecast.day0.precipitationChance'], 57);
        assert.equal(states['forecast.day1.precipitationChance'], 0);
        assert.equal(
            objects[`${NAMESPACE}.forecast.day1.precipitationChance`].common.role,
            'value.precipitation.forecast.1',
        );
    });

    it('store the forecast in the common format', async () => {
        const { parseForecast, selectForecast } = require('@iobroker/adapter-core/forecast');
        const { adapter, objects } = createAdapter();
        const states = connect(adapter, objects);
        await adapter.parseForecast(JSON.parse(JSON.stringify(require('./lib/forecast.json'))));

        assert.equal(objects[`${NAMESPACE}.forecast.series`].type, 'folder');
        for (const [name, unit] of [
            ['temperature', '°C'],
            ['precipitation', 'mm/h'],
            ['windSpeed', 'm/s'],
            ['clouds', '%'],
        ]) {
            assert.equal(objects[`${NAMESPACE}.forecast.series.${name}`].common.role, 'json.forecast');
            const forecast = parseForecast(states[`forecast.series.${name}`]);
            assert.equal(forecast.unit, unit);
            assert.equal(selectForecast(forecast, { start: forecast.points[0].start }).status, 'ok', 'no gaps');
        }
    });
});

describe('forecast series', () => {
    const { getForecastSeries } = require('../build/forecastSeries');
    const HOUR = 3_600_000;
    const T = Date.UTC(2027, 0, 2, 12);
    const entry = (hours, rest) => ({
        dt: (T + hours * HOUR) / 1000,
        main: { temp: 5 },
        wind: { speed: 2 },
        clouds: { all: 50 },
        ...rest,
    });

    it('rain is the amount of the 3 hours before the time', () => {
        const { precipitation } = getForecastSeries(
            [entry(0, { rain: { '3h': 3 } }), entry(3, { rain: { '3h': 1.5 }, snow: { '3h': 0.3 } }), entry(6)],
            false,
            T,
        );
        assert.deepEqual(precipitation.points, [
            { start: T - 3 * HOUR, end: T, value: 1 },
            { start: T, end: T + 3 * HOUR, value: 0.6 },
            { start: T + 3 * HOUR, end: T + 6 * HOUR, value: 0 },
        ]);
    });

    it('the temperature applies around the time, and there is a value for now', () => {
        const { temperature } = getForecastSeries(
            [entry(0, { main: { temp: -1 } }), entry(3, { main: { temp: 4 } })],
            false,
            T,
        );
        assert.deepEqual(temperature.points, [
            { start: T - 3 * HOUR, end: T - 1.5 * HOUR, value: -1 },
            { start: T - 1.5 * HOUR, end: T + 1.5 * HOUR, value: -1 },
            { start: T + 1.5 * HOUR, end: T + 4.5 * HOUR, value: 4 },
        ]);
    });

    it('a missing value leaves a gap, and imperial units do not change the unit of the rain', () => {
        const series = getForecastSeries([entry(0), entry(3, { main: {} }), entry(6)], true, T);
        assert.equal(series.temperature.points.length, 3);
        assert.equal(series.temperature.points[2].start, T + 4.5 * HOUR);
        assert.deepEqual(
            [series.temperature.unit, series.windSpeed.unit, series.precipitation.unit],
            ['°F', 'mph', 'mm/h'],
        );
    });
});
