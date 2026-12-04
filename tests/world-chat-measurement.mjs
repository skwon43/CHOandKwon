export function parseServerTiming(header) {
  return Object.fromEntries(
    (header ?? "").split(",").flatMap((part) => {
      const [name, ...fields] = part.trim().split(";");
      const duration = fields.find((field) => field.trim().startsWith("dur="));
      const milliseconds =
        duration === undefined ? NaN : Number(duration.trim().slice(4));
      return /^[a-z_]+$/.test(name) && Number.isFinite(milliseconds)
        ? [[name, milliseconds]]
        : [];
    }),
  );
}

export function summarizeMilliseconds(samples) {
  const metricNames = new Set(samples.flatMap(Object.keys));
  return Object.fromEntries(
    [...metricNames].sort().map((metric) => {
      const values = samples
        .map((sample) => sample[metric])
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
      const count = values.length;
      const lowerMiddle = values[Math.floor((count - 1) / 2)];
      const upperMiddle = values[Math.ceil((count - 1) / 2)];
      const round = (value) => Math.round(value * 1000) / 1000;
      return [
        metric,
        {
          count,
          average: round(values.reduce((sum, value) => sum + value, 0) / count),
          median: round((lowerMiddle + upperMiddle) / 2),
          p95: round(values[Math.ceil(count * 0.95) - 1]),
          max: round(values.at(-1)),
        },
      ];
    }),
  );
}
