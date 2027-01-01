import { redirect } from "next/navigation";

/** The short address the apps show: acadmate.com.ng/link */
export default function LinkPage() {
  redirect("/dashboard/devices");
}
