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
        require.cache[adapterCore] = { id: adapterCore, filename: adapterCore, loaded: true, exports: { Adapter } };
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
});
