import {defineSchema,defineTable} from "convex/server";
import {v} from "convex/values";

export const questionFields = {
  subject:v.string(),topic:v.string(),question:v.string(),option_a:v.string(),option_b:v.string(),option_c:v.string(),option_d:v.string(),
  correct_answer:v.union(v.literal("A"),v.literal("B"),v.literal("C"),v.literal("D")),
  explanation:v.string(),difficulty:v.union(v.literal("easy"),v.literal("medium"),v.literal("hard")),
};
export const identity=v.object({id:v.string(),slug:v.string(),name:v.string()});
export const filter=v.object({universityId:v.optional(v.string()),subject:v.optional(v.string()),topic:v.optional(v.string()),difficulty:v.optional(v.string()),exact:v.optional(v.boolean()),search:v.optional(v.string())});
export const entry=v.object({id:v.string(),index:v.number(),...questionFields});
export default defineSchema({
  gate:defineTable({provider:v.literal("convex"),state:v.union(v.literal("staging"),v.literal("active")),revision:v.number()}),
  banks:defineTable({canonical_id:v.string(),slug:v.string(),name:v.string()}).index("by_key_id",["canonical_id"]),
  questions:defineTable({id:v.string(),university_id:v.string(),university_slug:v.string(),import_batch_id:v.string(),created_at:v.string(),...questionFields}),
  refs:defineTable({id:v.string(),question_id:v.id("questions"),group_key:v.string(),university_id:v.string(),subject:v.string(),topic:v.string(),difficulty:v.string(),created_at:v.string(),random_key:v.string(),missing:v.boolean()})
    .index("by_key_id",["id"]).index("by_uni_id",["university_id","id"])
    .index("by_group_time",["group_key","created_at","id"])
    .index("by_group_random",["group_key","random_key","id"]),
  groups:defineTable({key:v.string(),university_id:v.string(),subject:v.string(),topic:v.string(),difficulty:v.string(),question_count:v.number(),missing_count:v.number(),last_at:v.string()})
    .index("by_key",["key"]).index("by_uni_key",["university_id","key"]),
});
