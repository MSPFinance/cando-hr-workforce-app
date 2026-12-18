function parseTime(value) {
  const match = String(value ?? "")
    .match(/^([01]\d|2[0-3]):([0-5]\d)$/);

  if (!match) {
    throw new Error("Invalid schedule time: " + value);
  }

  return Number(match[1]) * 60 + Number(match[2]);
}

export function calculateSchedule({
  shiftStart,
  shiftEnd,
  breaks = [],
  offDay = false
}) {
  if (offDay) {
    return {
      grossMinutes: 0,
      breakMinutes: 0,
      lunchMinutes: 0,
      productiveMinutes: 0,
      overnight: false
    };
  }

  const start = parseTime(shiftStart);
  const rawEnd = parseTime(shiftEnd);

  if (start === rawEnd) {
    throw new Error("Ambiguous zero-length shift");
  }

  const overnight = rawEnd < start;
  const end = overnight ? rawEnd + 1440 : rawEnd;

  const intervals = breaks.map(item => {
    let from = parseTime(item.start);
    let to = parseTime(item.end);

    if (from < start && overnight) from += 1440;
    if (to < start && overnight) to += 1440;

    if (
      from < start ||
      to > end ||
      to <= from
    ) {
      throw new Error("Invalid scheduled break interval");
    }

    if (!["break", "lunch"].includes(item.type)) {
      throw new Error("Unsupported break type");
    }

    return { from, to, type: item.type };
  }).sort((a, b) => a.from - b.from);

  let breakMinutes = 0;
  let lunchMinutes = 0;
  let previousEnd = start;

  for (const item of intervals) {
    if (item.from < previousEnd) {
      throw new Error("Overlapping scheduled breaks");
    }

    const duration = item.to - item.from;

    if (item.type === "lunch") {
      lunchMinutes += duration;
    } else {
      breakMinutes += duration;
    }

    previousEnd = item.to;
  }

  const grossMinutes = end - start;

  return {
    grossMinutes,
    breakMinutes,
    lunchMinutes,
    productiveMinutes:
      grossMinutes - breakMinutes - lunchMinutes,
    overnight
  };
}
