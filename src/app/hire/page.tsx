import { redirect } from "next/navigation";

/** Hiring Desk removed — users land on Desk instead. */
export default function HireRedirect() {
  redirect("/desk");
}
