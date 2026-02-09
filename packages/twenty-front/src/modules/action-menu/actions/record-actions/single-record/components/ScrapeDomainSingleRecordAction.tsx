import { useMutation } from '@apollo/client';

import { Action } from '@/action-menu/actions/components/Action';
import { useSelectedRecordIdOrThrow } from '@/action-menu/actions/record-actions/single-record/hooks/useSelectedRecordIdOrThrow';
import { SCRAPE_COMPANY_DOMAIN } from '@/domain-enrichment/graphql/mutations/scrapeCompanyDomain';
import { SnackBarVariant } from '@/ui/feedback/snack-bar-manager/components/SnackBar';
import { useSnackBar } from '@/ui/feedback/snack-bar-manager/hooks/useSnackBar';

export const ScrapeDomainSingleRecordAction = () => {
  const recordId = useSelectedRecordIdOrThrow();
  const { enqueueSnackBar } = useSnackBar();

  const [scrapeCompanyDomain, { loading }] = useMutation(
    SCRAPE_COMPANY_DOMAIN,
    {
      onCompleted: (data) => {
        const result = data.scrapeCompanyDomain;

        if (result.error) {
          enqueueSnackBar(`Domain scrape failed: ${result.error}`, {
            variant: SnackBarVariant.Error,
          });

          return;
        }

        const statusMessage = result.isActive
          ? `Domain ${result.domain} is active (${result.domainStatus})`
          : `Domain ${result.domain} is ${result.domainStatus.toLowerCase()}`;

        const parentInfo = result.parentDomainDetected
          ? ` - Redirects to ${result.parentDomainDetected}`
          : '';

        enqueueSnackBar(`${statusMessage}${parentInfo}`, {
          variant: SnackBarVariant.Success,
        });
      },
      onError: (error) => {
        enqueueSnackBar(`Failed to scrape domain: ${error.message}`, {
          variant: SnackBarVariant.Error,
        });
      },
    },
  );

  const handleClick = async () => {
    if (loading) {
      return;
    }

    await scrapeCompanyDomain({
      variables: { companyId: recordId },
    });
  };

  return <Action onClick={handleClick} />;
};
