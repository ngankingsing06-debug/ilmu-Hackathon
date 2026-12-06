/**
 * Forecast: how many of one product to bake on a target date, from its sales history
 * (proposal §7 ①②③). Pure functions: every number is computed here, nothing is read or stored.
 */
export type { ForecastOptions, ProductDay, ProductForecast } from "./lib/types.js";
export { estimateDemand, lostSales, shareSoldBy, soldOutAt } from "./lib/demand.js";
export { forecastProduct } from "./lib/forecast.js";
export { crostonSba, demandOver, retailDemand, type DailyDemand, type RetailDemand } from "./lib/retail.js";
