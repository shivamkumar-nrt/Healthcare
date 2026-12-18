"""CMS pages request validation schemas."""

from app.core.dto import Field, enum_of, string
from app.modules.cms_pages.entity.cms_pages_entity import OG_TYPES, SLUG, STATUSES, TWITTER_CARDS


def _optional(*rules) -> Field:
    return Field(*rules, optional=True)


FIELDS = {
    "title": Field(*string("title", 200, 2)),
    "slug": Field(
        (lambda v: isinstance(v, str) and bool(SLUG.fullmatch(v)),
         "slug must match /^[a-z0-9]+(?:-[a-z0-9]+)*$/ regular expression"),
        *string("slug", 200, 2),
    ),
    "content": Field((lambda v: isinstance(v, str) and len(v) >= 2,
                      "content must be longer than or equal to 2 characters"),
                     (lambda v: isinstance(v, str), "content must be a string")),
    "status": _optional(*enum_of("status", STATUSES)),
    "metaTitle": _optional(*string("metaTitle", 60)),
    "metaDescription": _optional(*string("metaDescription", 160)),
    "featuredImage": _optional((lambda v: isinstance(v, str), "featuredImage must be a string")),
    "ogTitle": _optional(*string("ogTitle", 60)),
    "ogDescription": _optional(*string("ogDescription", 160)),
    "ogImage": _optional((lambda v: isinstance(v, str), "ogImage must be a string")),
    "ogType": _optional(*enum_of("ogType", OG_TYPES)),
    "twitterCard": _optional(*enum_of("twitterCard", TWITTER_CARDS)),
    "twitterTitle": _optional(*string("twitterTitle", 60)),
    "twitterDescription": _optional(*string("twitterDescription", 160)),
    "twitterImage": _optional((lambda v: isinstance(v, str), "twitterImage must be a string")),
}
