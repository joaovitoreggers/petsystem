import { IsIn } from 'class-validator';
import { type NotificationChannel } from '../../notifications/notifications.service';

export class SendTeamMemberPinCodeDto {
  @IsIn(['sms', 'whatsapp'])
  channel!: NotificationChannel;
}
