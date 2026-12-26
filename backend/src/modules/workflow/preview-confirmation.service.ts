import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';

/** Stores short-lived, single-use plans bound to an actor and request intent. */
@Injectable()
export class PreviewConfirmationService {
  private readonly pending = new Map<
    string,
    {
      actor: string;
      intent: string;
      plan: string;
      expires: number;
    }
  >();

  issue(actor: string, intent: unknown, plan: unknown): string {
    if (!actor) {
      throw new ConflictException('An authenticated actor is required.');
    }
    const now = Date.now();
    for (const [key, value] of this.pending) {
      if (value.expires <= now) {
        this.pending.delete(key);
      }
    }
    if (this.pending.size >= 1000) {
      throw new ServiceUnavailableException('Too many pending confirmations.');
    }
    const token = randomUUID();
    this.pending.set(token, {
      actor,
      intent: JSON.stringify(intent),
      plan: JSON.stringify(plan),
      expires: now + 10 * 60 * 1000,
    });
    return token;
  }

  consumePlan<T>(actor: string, intent: unknown, token?: string): T {
    const saved = token ? this.pending.get(token) : undefined;
    if (
      !saved ||
      saved.expires <= Date.now() ||
      saved.actor !== actor ||
      saved.intent !== JSON.stringify(intent)
    ) {
      throw new ConflictException('A matching, unexpired preview is required.');
    }
    this.pending.delete(token!);
    return JSON.parse(saved.plan) as T;
  }
}
