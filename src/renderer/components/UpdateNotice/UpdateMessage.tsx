import { Button, Flex, Text } from '@radix-ui/themes'
import type { Update } from '../../../shared/updates'
import { useUpdates } from '../../contexts/UpdateContext'

/** Links open in the browser, which also downloads the installer. */
export function UpdateMessage({ update }: { update: Update }) {
  const { version, isDownloading, startDownload } = useUpdates()

  if (isDownloading && update.installerUrl) {
    return (
      <>
        <div className="update-text">
          <Text as="p" size="3" weight="medium">
            Your browser is downloading DataPup {update.version}
          </Text>
          <Text as="p" size="2" color="gray">
            Then quit DataPup and open the file. Your connections stay.
          </Text>
        </div>
        <Button asChild variant="soft">
          <a href={update.installerUrl} target="_blank" rel="noreferrer">
            Download again
          </a>
        </Button>
      </>
    )
  }

  return (
    <>
      <div className="update-text">
        <Text as="p" size="3" weight="medium">
          DataPup {update.version} is out
        </Text>
        <Text as="p" size="2" color="gray">
          You have {version}.
        </Text>
      </div>
      <Flex gap="2">
        <Button asChild>
          <a
            href={update.installerUrl ?? update.notesUrl}
            target="_blank"
            rel="noreferrer"
            onClick={() => update.installerUrl && startDownload()}
          >
            Download
          </a>
        </Button>
        <Button asChild variant="soft">
          <a href={update.notesUrl} target="_blank" rel="noreferrer">
            What&apos;s new
          </a>
        </Button>
      </Flex>
    </>
  )
}
