import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { mergeMap, Observable } from 'rxjs';
import { SmsService } from './sms.service';

/**
 * Serverless (Vercel)-এ পেছনের timer চলে না: তাই অর্ডারের request শেষ হলে (transaction commit-এর পরে)
 * উত্তর ফেরত দেওয়ার আগেই সারিতে থাকা SMS পাঠানো হয়। সাধারণ server-এ কিছুই করে না।
 */
@Injectable()
export class SmsFlushInterceptor implements NestInterceptor {
  constructor(private sms: SmsService) {}
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<any> {
    if (!process.env.VERCEL) return next.handle();
    return next.handle().pipe(mergeMap(async (data) => {
      if (this.sms.pending) { this.sms.pending = false; await this.sms.flush(20); }
      return data;
    }));
  }
}
