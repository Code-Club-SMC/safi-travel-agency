// For records that can only be added. Any attempt to change or remove one fails.
export function appendOnly(schema, message) {
  const refuse = () => { throw new Error(message); };
  schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'], refuse);
  schema.pre(['updateOne', 'deleteOne'], { document: true, query: false }, refuse);
  schema.pre('save', function onlyNew() { if (!this.isNew) refuse(); });
}
