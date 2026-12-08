package company

import (
	"errors"
	"strings"
	"testing"

	"stackhub.com/stackhub/internal/apperr"
)

func TestWebsiteDomain(t *testing.T) {
	cases := map[string]string{
		"":                                "",
		"https://brightpath.example":      "brightpath.example",
		"https://www.Brightpath.Example/": "brightpath.example",
		"http://shop.brightpath.example:8080/x?y=1": "shop.brightpath.example",
		"brightpath.example":                        "brightpath.example",
		"ftp://brightpath.example":                  "",
		"https://localhost":                         "",
		"not a url":                                 "",
	}
	for in, want := range cases {
		if got := websiteDomain(in); got != want {
			t.Errorf("websiteDomain(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestDomainMatches(t *testing.T) {
	cases := []struct {
		site, email string
		want        bool
	}{
		{"brightpath.example", "sofie@brightpath.example", true},
		{"brightpath.example", "sofie@BRIGHTPATH.example", true},
		{"brightpath.example", "sofie@mail.brightpath.example", true},
		{"shop.brightpath.example", "sofie@brightpath.example", true},
		{"brightpath.example", "sofie@notbrightpath.example", false},
		{"brightpath.example", "sofie@brightpath.example.evil.test", false},
		{"brightpath.example", "sofie@gmail.com", false},
		{"gmail.com", "anyone@gmail.com", false}, // a free provider never counts
		{"", "sofie@brightpath.example", false},
		{"brightpath.example", "no-at-sign", false},
	}
	for _, c := range cases {
		if got := domainMatches(c.site, c.email); got != c.want {
			t.Errorf("domainMatches(%q, %q) = %v, want %v", c.site, c.email, got, c.want)
		}
	}
}

func kindOf(err error) apperr.Kind {
	var ae *apperr.Error
	if errors.As(err, &ae) {
		return ae.Kind
	}
	return 0
}

func TestValidateAccountType(t *testing.T) {
	for _, ok := range []string{"person", "company"} {
		if err := validateAccountType(ok); err != nil {
			t.Errorf("validateAccountType(%q) = %v", ok, err)
		}
	}
	for _, bad := range []string{"", "Company", "admin", "agency"} {
		if kindOf(validateAccountType(bad)) != apperr.KindInvalid {
			t.Errorf("validateAccountType(%q) should be invalid", bad)
		}
	}
}

func TestValidateRole(t *testing.T) {
	if validateRole("member") != nil || validateRole("manager") != nil {
		t.Fatal("member and manager must be valid")
	}
	for _, bad := range []string{"", "owner", "admin", "Manager"} {
		if kindOf(validateRole(bad)) != apperr.KindInvalid {
			t.Errorf("validateRole(%q) should be invalid", bad)
		}
	}
}

func TestValidateRejectionReason(t *testing.T) {
	if got, err := validateRejectionReason("  Website is not theirs.  "); err != nil || got != "Website is not theirs." {
		t.Errorf("got %q, %v", got, err)
	}
	if kindOf(func() error { _, err := validateRejectionReason("   "); return err }()) != apperr.KindInvalid {
		t.Error("an empty reason must be refused")
	}
	long := strings.Repeat("é", maxRejectionReason+1)
	if kindOf(func() error { _, err := validateRejectionReason(long); return err }()) != apperr.KindInvalid {
		t.Error("a reason over the limit must be refused")
	}
	if _, err := validateRejectionReason(strings.Repeat("é", maxRejectionReason)); err != nil {
		t.Errorf("a reason at the limit must pass (runes, not bytes): %v", err)
	}
}
