function mergeRanges(ranges) {
  const sorted = ranges.map(range => {
    const { start, end } = range;

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end <= start
    ) {
      throw new Error("Invalid time interval");
    }

    return { start, end };
  }).sort((a, b) => a.start - b.start);

  const result = [];

  for (const range of sorted) {
    const last = result[result.length - 1];

    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      result.push({...range});
    }
  }

  return result;
}

function subtractRanges(base, exclusions) {
  let result = mergeRanges(base);

  for (const exclusion of mergeRanges(exclusions)) {
    result = result.flatMap(range => {
      if (
        exclusion.end <= range.start ||
        exclusion.start >= range.end
      ) {
        return [range];
      }

      const remaining = [];

      if (exclusion.start > range.start) {
        remaining.push({
          start: range.start,
          end: exclusion.start
        });
      }

      if (exclusion.end < range.end) {
        remaining.push({
          start: exclusion.end,
          end: range.end
        });
      }

      return remaining;
    });
  }

  return result;
}

function totalMinutes(ranges) {
  return mergeRanges(ranges).reduce(
    (total, range) =>
      total + range.end - range.start,
    0
  );
}

export function reconcileProductiveTime({
  shift,
  scheduledBreaks = [],
  worked = []
}) {
  const grossMinutes = totalMinutes([shift]);

  const productiveWindows = subtractRanges(
    [shift],
    scheduledBreaks
  );

  const mergedWorked = mergeRanges(worked);
  const intersections = productiveWindows.flatMap(
    window => mergedWorked.flatMap(log => {
      const start = Math.max(
        window.start, log.start
      );

      const end = Math.min(
        window.end, log.end
      );

      return end > start ? [{start, end}] : [];
    })
  );

  const expectedProductiveMinutes =
    totalMinutes(productiveWindows);

  const productiveCoverageMinutes =
    totalMinutes(intersections);

  return {
    grossMinutes,
    scheduledNonproductiveMinutes:
      grossMinutes - expectedProductiveMinutes,
    expectedProductiveMinutes,
    productiveCoverageMinutes,
    uncoveredProductiveMinutes:
      Math.max(
        0,
        expectedProductiveMinutes -
        productiveCoverageMinutes
      )
  };
}
