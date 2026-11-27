// Fills {name} placeholders in a prompt template. {{ and }} become literal
// braces, so JSON examples can be written inside templates.
// Same function as ContentGen-based prototypes/js/prompts.js, kept here so the
// current tool doesn't depend on the old prototype files.

export function fillTemplate(template, values) {
  return template.replace(/\{\{|\}\}|\{(\w+)\}/g, (match, name) => {
    if (match === '{{') return '{';
    if (match === '}}') return '}';
    return values[name];
  });
}
