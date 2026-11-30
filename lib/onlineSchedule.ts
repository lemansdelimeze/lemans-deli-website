export function isTuesdayInTurkey(now = new Date()) {
  return (
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Istanbul",
      weekday: "long",
    }).format(now) === "Tuesday"
  );
}
