# Older changes
## 2.0.4 (2026-10-22)
* (@GermanBluefox) Fixed raw translation keys (e.g. openweathermap_Wed) in the widget with vis-2 2.15.x (#750)
* (@GermanBluefox) The widget requires vis-2 2.20.2 or newer, if vis-2 is installed

## 2.0.3 (2026-10-17)
* (@GermanBluefox) Updated packages

## 2.0.2 (2026-10-13)
* (@GermanBluefox) Updated packages
* (@GermanBluefox) Admin 7.6.20+ is required. Fixed the build on CI (missing node types). The API key is protected now. Fixed the schema errors of the configuration

## 2.0.1 (2026-09-08)
* (@GermanBluefox) The weather widget is now shown as a live preview in the admin configuration too

## 2.0.0 (2026-08-16)
* (@JDCodes) Added feels_like temperature, visibility and the day name (long and short) as text
* (@JDCodes) Daily rain and snow are now totals and not averages
* (@JDCodes) Fixed NaN for rain and snow
* (@GermanBluefox) Minimal supported Node.js version is now 22
* (ioBroker-Bot) Adapter requires js-controller >= 6.0.11 now

## 1.4.0 (2025-08-03)
* (@tt-tom17) Added wind direction as text

## 1.3.0 (2025-05-21)
* (bluefox) Widget was completely ported to TypeScript
* (bluefox) Backend was completely ported to TypeScript

## 1.2.0 (2024-07-23)
* (bluefox) Widget was partly ported to TypeScript

## 1.1.2 (2024-07-07)
* (bluefox) Removed withStyles package

## 1.0.4 (2023-12-05)
* (bluefox) Used the JSON config for configuration dialog
* (bluefox) Added title to widget

## 0.4.5 (2023-10-09)
* (feuer-sturm) changed german translation

## 0.4.4 (2023-09-29)
* (bluefox) Updated packages

## 0.4.3 (2023-09-09)
* (bluefox) Corrected vis-2 widget

## 0.4.2 (2023-08-11)
* (bluefox) Optimized the state subscription in vis-2 widget

## 0.3.11 (2023-07-19)
* (bluefox) Small layout changes

## 0.3.10 (2023-06-28)
* (bluefox) Added support for the new vis

## 0.3.9 (2023-06-07)
* (bluefox) updated build process

## 0.3.8 (2023-03-09)
* (bluefox) update packages

## 0.3.6 (2023-02-27)
* (Bluefox) Installation from GitHub is not possible anymore

## 0.3.4 (2023-02-22)
* (Bluefox) Updated packages

## 0.3.3 (2022-10-24)
* (Bluefox) Updated widget for vis 2.0

## 0.3.0 (2022-07-12)
* (Bluefox) Added new widget for vis 2.0

## 0.2.5 (2022-06-12)
* (Apollon77) Make sure all forecast data are processed correctly

## 0.2.4 (2022-04-19)
* (Apollon77) Fixed a crash case when states have invalid metadata

## 0.2.3 (2022-03-15)
* (Apollon77) Increase timeout to read data to 10s

## 0.2.2 (2022-03-11)
* (Apollon77) Fix crash case (Sentry IOBROKER-OPENWEATHERMAP-1)

## 0.2.1 (2022-03-10)
* (Apollon77) Move schedule if default is used and adjust to once an hour to better spread the requests over time to prevent peaks; Additionally add a random delay in the start minute
* (klein0r) updated everything
* (Apollon77) updated unload/stop handling

## 0.1.0
* (bluefox) first release
