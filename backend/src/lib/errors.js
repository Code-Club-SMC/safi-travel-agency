// An error the user can read. `fields` holds one message per form field.
export class AppError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const notFound = (what) => new AppError(404, `This ${what} no longer exists. Go back to the list and refresh it.`);
export const fieldError = (field, message) => new AppError(422, message, { [field]: message });
