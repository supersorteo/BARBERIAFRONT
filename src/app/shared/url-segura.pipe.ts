import { Pipe, PipeTransform, SecurityContext, inject } from '@angular/core';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';

// Angular antepone "unsafe:" a whatsapp://; solo ese formato exacto se marca como seguro, el resto pasa por el sanitizador normal
const WHATSAPP = /^whatsapp:\/\/send\?phone=\d{6,15}(&text=[A-Za-z0-9%._~!*'()-]*)?$/;

@Pipe({ name: 'urlSegura', standalone: true })
export class UrlSeguraPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);
  transform(url: string): SafeUrl | string {
    if (WHATSAPP.test(url)) return this.sanitizer.bypassSecurityTrustUrl(url);
    return this.sanitizer.sanitize(SecurityContext.URL, url) ?? '';
  }
}
