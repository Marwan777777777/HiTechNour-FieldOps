// Use the server's Cairo day and ISO calendar dates, independent of device timezone.
export function assignmentPeriod(row: { start_date: string; end_date: string }, today: string) {
  if (row.end_date < today) return "past";
  return row.start_date > today ? "upcoming" : "today";
}

export function orderGroup(row: { status: string; due_date: string | null }, today: string) {
  if (row.status === "done") return "done";
  return row.due_date && row.due_date <= today ? "due" : "other";
}
