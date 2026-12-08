import { api } from "./client";
import { scopeFrom } from "@/lib/correctionscope";

/* What the signed-in login may decide, asked of the site — see
   lib/correctionscope.js. Never fatal: a site that does not have the method
   yet, or a read that fails, is `null`, and the queue is left as the site
   listed it. */
export async function readCorrectionScope() {
	try {
		const r = await api("/api/method/manna_hr.api.my_correction_scope");
		return scopeFrom(r && r.message);
	} catch {
		return null;
	}
}
