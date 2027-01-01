import nodemailer from 'nodemailer';
import { decrypt } from './secrets.js';

// Sends with the email setting of a user. The connection is always encrypted, because the password travels over it.
export function mailerOf({ host, port, username, password }) {
  return nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: port !== 465, auth: { user: username, pass: decrypt(password) },
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
}

// What staff can do about a mail that failed. The technical text stays in the log of the server.
export function mailProblem(error) {
  if (error.code === 'EAUTH') return 'The mail server did not accept the username or password. Correct the email setting of your user.';
  if (['EDNS', 'ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'ETLS'].includes(error.code)) return 'The mail server could not be reached securely. Check the host and port in the email setting of your user, then try again.';
  if (error.code === 'EENVELOPE') return 'The mail server refused this address. Check the email address of the customer.';
  return 'The mail server refused the email. Try again later.';
}
