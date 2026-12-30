import { Clock, ExternalLink, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import type { DeliveryZone, Language } from '../types';
import { t } from '../utils/i18n';

interface ContactViewProps {
  settings: Record<string, string>;
  zones: DeliveryZone[];
  lang: Language;
}

export function ContactView({ settings, zones, lang }: ContactViewProps) {
  const lat = Number(settings['map_lat'] || '27.0104');
  const lng = Number(settings['map_lng'] || '84.8770');
  const mapConfirmed = settings['map_confirmed'] === 'true';
  const whatsappClean = (settings['whatsapp_number'] || '9779801151000').replace(/\D/g, '');
  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.015}%2C${lat - 0.01}%2C${lng + 0.015}%2C${lat + 0.01}&layer=mapnik&marker=${lat}%2C${lng}`;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      <div className="border-b border-[#E6DEC8] pb-6">
        <p className="text-xs text-[#6B584B]">Siya Chiya · Birgunj, Parsa, Madhesh Province, Nepal</p>
        <h1 className="text-3xl sm:text-4xl font-semibold text-[#231710] mt-1">
          {t('contactHeading', lang)}
        </h1>
        <p className="text-sm text-[#5C4B3E] mt-2 max-w-2xl">
          {lang === 'ne'
            ? 'वीरगञ्ज अफिसका लागि थोक चिया फ्लास्क, कार्यक्रम क्याटरिङ, वा सक्रिय डेलिभरी सहयोगको लागि हाम्रो टिमलाई सिधै फोन वा ह्वाट्सएप गर्नुहोस्।'
            : 'Need bulk office tea flasks, catering for Birgunj events, or help with an active delivery? Reach our team directly by phone or WhatsApp.'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Contact Details */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-5">
          <div>
            <p className="text-xs font-medium text-[#6B584B]">Shop Address</p>
            <p className="text-sm text-[#231710] mt-1 flex items-start gap-2">
              <MapPin className="w-4 h-4 text-[#2D5A3D] mt-0.5 shrink-0" />
              {settings['shop_address']}
            </p>
          </div>

          <div>
            <p className="text-xs font-medium text-[#6B584B]">Phone Orders & Support</p>
            <a
              href={`tel:${settings['contact_phone']}`}
              className="text-base font-mono font-semibold text-[#2D5A3D] hover:underline mt-1 inline-flex items-center gap-2"
            >
              <Phone className="w-4 h-4" />
              {settings['contact_phone']}
            </a>
          </div>

          <div>
            <p className="text-xs font-medium text-[#6B584B]">WhatsApp Ordering</p>
            <a
              href={`https://wa.me/${whatsappClean}?text=${encodeURIComponent('Namaste Siya Chiya! I would like to place a tea order in Birgunj.')}`}
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold hover:bg-[#234730]"
            >
              <MessageCircle className="w-4 h-4" />
              Chat on WhatsApp
            </a>
          </div>

          <div>
            <p className="text-xs font-medium text-[#6B584B]">Email</p>
            <a
              href={`mailto:${settings['contact_email']}`}
              className="text-sm text-[#231710] hover:underline mt-1 inline-flex items-center gap-2"
            >
              <Mail className="w-4 h-4 text-[#2D5A3D]" />
              {settings['contact_email']}
            </a>
          </div>

          <div>
            <p className="text-xs font-medium text-[#6B584B]">Opening Hours (Asia/Kathmandu)</p>
            <p className="text-sm text-[#231710] mt-1 flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#2D5A3D]" />
              {settings['opening_hours']}
            </p>
          </div>

          <div className="pt-4 border-t border-[#F0E9DC] flex flex-wrap gap-4 text-xs font-medium text-[#2D5A3D]">
            {settings['facebook_url'] && (
              <a href={settings['facebook_url']} target="_blank" rel="noreferrer" className="hover:underline inline-flex items-center gap-1">
                Facebook Page <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {settings['instagram_url'] && (
              <a href={settings['instagram_url']} target="_blank" rel="noreferrer" className="hover:underline inline-flex items-center gap-1">
                Instagram <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>

        {/* Embedded Birgunj Map */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-[#E6DEC8] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#E6DEC8] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-sans text-sm font-semibold text-[#231710]">
                {mapConfirmed ? 'Verified Siya Chiya Shop Pin' : 'Birgunj, Parsa Service Map'}
              </h2>
              <p className="text-xs text-[#6B584B]">
                {mapConfirmed
                  ? `Exact shop coordinates (${lat.toFixed(4)}, ${lng.toFixed(4)})`
                  : 'Default Birgunj center shown — shop owner can confirm exact GPS coordinates in Admin Settings.'}
              </p>
            </div>
            <a
              href={`https://www.google.com/maps?q=${lat},${lng}`}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-medium text-[#2D5A3D] hover:underline inline-flex items-center gap-1"
            >
              Open in Google Maps <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="flex-1 min-h-[340px] bg-[#EFE8DC]">
            <iframe
              title="Siya Chiya Birgunj Location Map"
              src={osmEmbedUrl}
              className="w-full h-full min-h-[340px] border-0"
              loading="lazy"
            />
          </div>

          <div className="px-5 py-3.5 bg-[#FAF8F4] border-t border-[#E6DEC8] text-xs text-[#6B584B]">
            Delivering to: {zones.map((z) => z.name).join(' · ')}
          </div>
        </div>
      </div>
    </div>
  );
}
