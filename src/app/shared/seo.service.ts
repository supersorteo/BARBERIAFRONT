import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { environment } from '../../environments/environment';

export interface PaginaSeo {
  titulo: string;
  descripcion: string;
  imagen?: string;
}

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly meta = inject(Meta);
  private readonly title = inject(Title);
  private readonly doc = inject(DOCUMENT);
  private readonly router = inject(Router);

  iniciar(): void {
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(() => this.aplicarRuta());
  }

  pagina(p: PaginaSeo): void {
    const url = this.urlCanonica();
    this.title.setTitle(p.titulo);
    this.meta.updateTag({ name: 'description', content: p.descripcion });
    this.meta.updateTag({ property: 'og:title', content: p.titulo });
    this.meta.updateTag({ property: 'og:description', content: p.descripcion });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ name: 'twitter:title', content: p.titulo });
    this.meta.updateTag({ name: 'twitter:description', content: p.descripcion });
    if (p.imagen) {
      const imagen = /^https?:\/\//.test(p.imagen) ? p.imagen : environment.siteUrl + '/' + p.imagen.replace(/^\/+/, '');
      this.meta.updateTag({ property: 'og:image', content: imagen });
      this.meta.updateTag({ name: 'twitter:image', content: imagen });
    }
  }

  private aplicarRuta(): void {
    let ruta = this.router.routerState.snapshot.root;
    while (ruta.firstChild) ruta = ruta.firstChild;
    if (ruta.data['noindex']) {
      this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
      this.canonical(null);
    } else {
      this.meta.updateTag({ name: 'robots', content: 'index, follow' });
      this.canonical(this.urlCanonica());
    }
  }

  private urlCanonica(): string {
    const ruta = this.router.url.split(/[?#]/)[0].replace(/\/+$/, '');
    return environment.siteUrl + ruta;
  }

  private canonical(url: string | null): void {
    let link = this.doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!url) {
      link?.remove();
      return;
    }
    if (!link) {
      link = this.doc.createElement('link');
      link.setAttribute('rel', 'canonical');
      this.doc.head.appendChild(link);
    }
    link.setAttribute('href', url);
  }
}
