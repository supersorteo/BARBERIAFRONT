import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';

// Angular antepone "unsafe:" a esquemas desconocidos como whatsapp://; solo se usa con enlaces armados por enlaceWhatsapp
@Pipe({ name: 'urlSegura', standalone: true })
export class UrlSeguraPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);
  transform(url: string): SafeUrl {
    return this.sanitizer.bypassSecurityTrustUrl(url);
  }
}
