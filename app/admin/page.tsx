import { redirect } from "next/navigation";

import { ADMIN_DEFAULT_HREF } from "@/lib/admin-nav";

export default function Page() {
  redirect(ADMIN_DEFAULT_HREF);
}
