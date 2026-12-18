export function isVtoRequest(type) {
  return [
    "vto",
    "vto - planned",
    "vto - unplanned"
  ].includes(String(type ?? "").trim().toLowerCase());
}

export function validateRequestDuration({
  type,
  durationMode = "days",
  startDate,
  endDate,
  hours,
  days,
  scheduledMinutes = null
}) {
  if (!startDate || !endDate || endDate < startDate) {
    throw new Error("Invalid request date range");
  }

  if (!["hours", "days"].includes(durationMode)) {
    throw new Error("Invalid duration mode");
  }

  if (durationMode === "hours") {
    if (!isVtoRequest(type)) {
      throw new Error("Only VTO supports hourly requests");
    }

    if (startDate !== endDate) {
      throw new Error(
        "Hourly VTO must cover one scheduled day"
      );
    }

    const quantity = Number(hours);

    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error("Enter valid requested hours");
    }

    if (
      scheduledMinutes === null ||
      scheduledMinutes === undefined ||
      !Number.isFinite(Number(scheduledMinutes)) ||
      Number(scheduledMinutes) <= 0
    ) {
      throw new Error("Employee schedule must be verified");
    }

    if (quantity * 60 > Number(scheduledMinutes)) {
      throw new Error("VTO exceeds scheduled duration");
    }

    return {
      durationMode: "hours",
      requested_hours: quantity,
      requested_days: null
    };
  }

  const quantity = Number(days);

  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error("Enter valid complete scheduled days");
  }

  return {
    durationMode: "days",
    requested_hours: null,
    requested_days: quantity
  };
}
