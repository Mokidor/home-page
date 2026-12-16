import { useEffect, useState } from "react";

import { useT } from "../../copy";
import { lucideIconProps } from "../../lib/lucide";
import { useUiStore } from "../../hooks/useUiStore";
import { Moon, Sun, Sunrise, Sunset } from "lucide-react";
import { formatClockFromDate, greetingKey } from "../../lib/format-time";

/**
 * Giant clock + time-of-day greeting (Requirements 17.1, 17.2).
 * Ticks once per second; pure formatting lives in `lib/format-time`.
 */
export function Clock() {
  const [now, setNow] = useState(() => new Date());
  const t = useT();
  const locale = useUiStore(s => s.locale);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const time = formatClockFromDate(now);
  const key = greetingKey(now.getHours());
  const Icon = { "greeting.morning": Sunrise, "greeting.afternoon": Sun,
    "greeting.evening": Sunset, "greeting.night": Moon }[key];
  const date = now.toLocaleDateString(locale, { month: "long", day: "numeric", weekday: "long" });

  return (
    <div className="hp-clock" data-time={time} aria-live="polite">
      <time className="hp-clock-time" dateTime={time}>
        {time}
      </time>
      <p className="hp-clock-greeting">
        <Icon {...lucideIconProps(20)} aria-hidden />
        {t(key)}<span aria-hidden="true" />{date}
      </p>
    </div>
  );
}
