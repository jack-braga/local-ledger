import * as React from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { parseDateInputValue, toDateInputValue } from "@/lib/dates";

interface DateInputProps {
  label: string;
  date: Date | undefined;
  onDateChange: (date: Date | undefined) => void;
  className?: string;
}

export function DateInput({ label, date, onDateChange, className }: DateInputProps) {
  // Local-time conversion: `toISOString()` would show the previous day east of UTC.
  const [value, setValue] = React.useState(() => toDateInputValue(date));

  React.useEffect(() => {
    setValue(toDateInputValue(date));
  }, [date]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    setValue(newValue);
    if (newValue) {
      const newDate = parseDateInputValue(newValue);
      if (newDate) {
        onDateChange(newDate);
      }
    } else {
      onDateChange(undefined);
    }
  };

  return (
    <div className={cn("space-y-2", className)}>
      <Label>{label}</Label>
      <Input
        type="date"
        value={value}
        onChange={handleChange}
        className="w-full"
      />
    </div>
  );
}

