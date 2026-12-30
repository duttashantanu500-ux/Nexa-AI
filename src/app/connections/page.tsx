import { redirect } from "next/navigation";

/** Connections page removed — each connector chat owns connect/disconnect. */
export default function ConnectionsRedirect() {
  redirect("/desk");
}
