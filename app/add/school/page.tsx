"use client";

import { EventForm } from "@/components/EventForm";

export default function AddSchoolPage() {
  return (
    <EventForm
      heading="School"
      blurb="School hours the week has to work around."
      lockedCategory="school"
      titlePlaceholder="School"
      defaultStartTime="08:00"
      defaultEndTime="15:10"
      defaultDaysOfWeek={[1, 2, 3, 4, 5]}
    />
  );
}
