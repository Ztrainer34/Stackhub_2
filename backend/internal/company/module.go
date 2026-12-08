// Package company serves company pages: a profile's account type, the
// verification queue behind the verified badge, a company's team and the
// links between a company and the tools it makes (docs/plans/company-pages.md).
//
// A company page is a profile with account_type = 'company'. Its own login is
// always a manager; accepted members with the manager role are managers too.
// Managers act for the company only on the company-only parts handled here:
// the stack, playbooks and profile fields are still edited from the company's
// own login.
package company

import (
	"stackhub.com/stackhub/internal/pg"
	"stackhub.com/stackhub/pkg/db"
)

// Handler serves this module's routes. main builds one at startup with the
// dependencies below; routes.go mounts its methods.
type Handler struct {
	DB      pg.TxBeginner
	Queries *db.Queries
}

func (h *Handler) service() companyService {
	return companyService{db: h.DB}
}
