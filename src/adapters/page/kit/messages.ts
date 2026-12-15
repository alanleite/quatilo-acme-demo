// Copied from Quatilo's design-system components, with the text in English.

const messages: Readonly<Record<string, string>> = {
  "layout.navigation": "Main navigation",
  "layout.breadcrumb": "Breadcrumb",
  "comments.add": "Add comment",
  "comments.cancel": "Cancel",
  "comments.list": "Comments",
  "comments.placeholder": "Write a comment",
  "comments.target": "Commenting on {target}",
  "comments.textLabel": "Comment",
  "comments.trigger": "＋ Add comment",
  "comments.triggerFor": "Comment on {target}",
  "feedback.assistant": "Message",
  "feedback.confirmed": "Confirmation",
  "feedback.warning": "Warning",
  "feedback.error": "Error",
  "field.optional": "optional",
  "reviewers.empty": "No one yet",
  "steps.list": "Steps",
};

const fill = (
  text: string,
  values: Readonly<Record<string, string | number>>,
) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) =>
    key in values ? String(values[key]) : all,
  );

/** The fixed interface text of the kit, in English. */
export const useMessages = () => ({
  t: (key: string, values: Readonly<Record<string, string | number>> = {}) =>
    fill(messages[key] ?? key, values),
});
