import mongoose from 'mongoose';
import { AppError } from '../lib/errors.js';

const UNIQUE_MESSAGES = {
  username: 'This username is already taken. Choose another one.',
  email: 'Another user already has this email address.',
  name: 'This name is already in use. Choose another one.',
  code: 'This code is already in use. Choose another one.',
  prefix: 'This prefix is already in use. Choose another one.',
  registration: 'This registration number is already in use.',
  startDate: 'There is already a rate for these currencies from this date. Edit that one instead.',
};

// Turns known technical errors into messages the user can act on.
function readable(error) {
  if (error instanceof AppError) return error;
  if (error.code === 11000) {
    const field = Object.keys(error.keyPattern ?? {}).find((name) => UNIQUE_MESSAGES[name]);
    const message = UNIQUE_MESSAGES[field] ?? 'This record already exists.';
    return new AppError(409, message, field && { [field]: message });
  }
  const { MongoNetworkError, MongoServerSelectionError } = mongoose.mongo;
  if (error instanceof MongoNetworkError || error instanceof MongoServerSelectionError || error instanceof mongoose.Error.MongooseServerSelectionError) {
    return new AppError(503, 'The system cannot reach its data right now. Wait a moment and try again. Before you repeat a save, check whether it was already saved.');
  }
  if (error instanceof mongoose.Error.CastError) return new AppError(404, 'This record was not found. Go back to the list and refresh it.');
  if (error.type === 'entity.too.large') return new AppError(413, 'This file is too large. Choose one smaller than 1 MB.');
  if (error.type === 'entity.parse.failed') return new AppError(400, 'The request could not be read. Refresh the page and try again.');
  return null;
}

export function unknownRoute(request, response, next) {
  next(new AppError(404, 'This address does not exist.'));
}

// eslint-disable-next-line no-unused-vars -- Express needs all four arguments to see an error handler
export function errorHandler(error, request, response, next) {
  const known = readable(error);
  if (!known || known.status === 503) console.error(`${request.method} ${request.originalUrl}`, error);
  const { status, message, fields } = known
    ?? new AppError(500, 'Something went wrong on our side. Try again, and tell your administrator if it keeps happening.');
  response.status(status).json({ message, fields });
}
